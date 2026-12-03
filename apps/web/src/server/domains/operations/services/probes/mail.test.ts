import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  type FakeSmtp,
  type FakeSmtpOptions,
  makeTestCertificate,
  startFakeSmtp,
  type TestCertificate,
} from "../../../mail/testing/smtp-fake";
import { collector } from "./collector";
import { readMailApi } from "./mail-outbox";
import type { ProbeConfig } from "./probe";
import { smtpServer } from "./smtp";

let certificate: TestCertificate;
beforeAll(() => {
  certificate = makeTestCertificate();
});
let fake: FakeSmtp | null = null;
afterEach(async () => {
  await fake?.close();
  fake = null;
});
const start = async (options: Omit<FakeSmtpOptions, "certificate">) => {
  fake = await startFakeSmtp({ ...options, certificate });
  return fake;
};

const empty: ProbeConfig = {
  publicUrl: undefined,
  scanner: null,
  oidc: [],
  mail: null,
  collector: false,
};
const signal = () => new AbortController().signal;
const mailOf = (tls: "tls" | "starttls" | "none", port: number, host = "localhost") => ({
  ...empty,
  mail: { host, port, tls, allowedHosts: new Set(["localhost"]) },
});

describe("the SMTP server probe", () => {
  it("isn't listed unless the setup is SMTP", () => {
    expect(smtpServer().configured(empty)).toEqual([]);
  });

  it("sends EHLO and QUIT and nothing else", async () => {
    const server = await start({ mode: "starttls", credentials: { user: "u", password: "pw" } });
    const [probe] = smtpServer().configured(mailOf("starttls", server.port));
    expect(await probe?.run(signal())).toMatchObject({ ok: true });
    expect(server.commands).toEqual(["EHLO localhost", "QUIT"]);
    expect(server.received).toEqual([]);
  });

  it("sends the same on plain SMTP to a listed relay", async () => {
    const server = await start({ mode: "plain" });
    const [probe] = smtpServer().configured(mailOf("none", server.port));
    expect(await probe?.run(signal())).toMatchObject({ ok: true });
    expect(server.commands).toEqual(["EHLO localhost", "QUIT"]);
  });

  it("opens TLS first on 465 and checks the certificate", async () => {
    const server = await start({ mode: "tls" });
    const [probe] = smtpServer({ ca: certificate.cert }).configured(mailOf("tls", server.port));
    expect(await probe?.run(signal())).toMatchObject({ ok: true });
    expect(server.commands).toEqual(["EHLO localhost", "QUIT"]);
  });

  it("is down with `tls` when the certificate isn't trusted", async () => {
    const server = await start({ mode: "tls" });
    const [probe] = smtpServer().configured(mailOf("tls", server.port));
    expect(await probe?.run(signal())).toEqual({ ok: false, code: "tls" });
    expect(server.commands).toEqual([]);
  });

  it("is down when refused and when the greeting never comes", async () => {
    const server = await start({ mode: "plain" });
    const { port } = server;
    await server.close();
    fake = null;
    const [gone] = smtpServer().configured(mailOf("none", port));
    expect(await gone?.run(signal())).toEqual({ ok: false, code: "refused" });
    const slow = await start({ mode: "plain", greetingDelayMs: 2000 });
    const [hung] = smtpServer({ timeoutMs: 100 }).configured(mailOf("none", slow.port));
    expect(await hung?.run(signal())).toEqual({ ok: false, code: "timeout" });
  });

  it("is down on a server that isn't SMTP", async () => {
    const { createServer } = await import("node:net");
    const http = createServer((s) => s.end("HTTP/1.1 400 Bad Request\r\n\r\n"));
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    const port = (http.address() as { port: number }).port;
    const [probe] = smtpServer().configured(mailOf("none", port));
    expect(await probe?.run(signal())).toEqual({ ok: false, code: "unexpected_answer" });
    http.close();
  });

  it("refuses a name that now resolves to a private address, without connecting", async () => {
    const server = await start({ mode: "plain" });
    const [probe] = smtpServer({ resolve: async () => ["10.0.0.5"] }).configured({
      ...empty,
      mail: {
        host: "mail.acme.example",
        port: server.port,
        tls: "starttls",
        allowedHosts: new Set(),
      },
    });
    expect(await probe?.run(signal())).toEqual({ ok: false, code: "not_allowed" });
    expect(server.commands).toEqual([]);
  });

  it("refuses a private literal and says `dns` for a name that doesn't resolve", async () => {
    const config = (host: string) => ({
      ...empty,
      mail: { host, port: 25, tls: "starttls" as const, allowedHosts: new Set<string>() },
    });
    const [literal] = smtpServer().configured(config("192.168.1.10"));
    expect(await literal?.run(signal())).toEqual({ ok: false, code: "not_allowed" });
    const [unknown] = smtpServer({ resolve: async () => [] }).configured(
      config("mail.acme.example"),
    );
    expect(await unknown?.run(signal())).toEqual({ ok: false, code: "dns" });
  });
});

describe("the name lookup and the connection", () => {
  it("stops a lookup that never answers at the deadline and at the signal", async () => {
    const config = {
      ...empty,
      mail: {
        host: "mail.acme.example",
        port: 25,
        tls: "starttls" as const,
        allowedHosts: new Set<string>(),
      },
    };
    const never = () => new Promise<string[]>(() => {});
    const [late] = smtpServer({ resolve: never, timeoutMs: 100 }).configured(config);
    expect(await late?.run(signal())).toEqual({ ok: false, code: "timeout" });
    const [stopped] = smtpServer({ resolve: never }).configured(config);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    expect(await stopped?.run(controller.signal)).toEqual({ ok: false, code: "timeout" });
  });

  it("connects to the address that was checked, not to what DNS says now", async () => {
    // A public address is checked and connected to; the name itself doesn't resolve (`.invalid`),
    // so a connection that went by name would end in `dns`, not in a refusal or a timeout.
    const [probe] = smtpServer({
      resolve: async () => ["93.184.216.34"],
      timeoutMs: 150,
    }).configured({
      ...empty,
      mail: { host: "mail.acme.invalid", port: 25, tls: "starttls", allowedHosts: new Set() },
    });
    const out = await probe?.run(signal());
    expect(out?.ok).toBe(false);
    expect(out && !out.ok ? out.code : "").not.toBe("dns");
  });
});

describe("the collector", () => {
  const read = (started: boolean, last: { at: number; ok: boolean } | null) => () => ({
    started,
    last,
  });
  const run = (last: { at: number; ok: boolean } | null) =>
    collector(read(true, last))
      .configured({ ...empty, collector: true })[0]
      ?.run(signal());

  it("isn't listed with telemetry off", () => {
    expect(collector(read(false, null)).configured(empty)).toEqual([]);
  });

  it("is up before an export is due and after a good one, down after a failed one", async () => {
    expect(await run(null)).toMatchObject({ ok: true });
    expect(await run({ at: 1, ok: true })).toMatchObject({ ok: true });
    expect(await run({ at: 1, ok: false })).toEqual({ ok: false, code: "refused" });
  });
});

describe("the API mail providers", () => {
  const now = () => new Date("2026-12-02T12:00:00Z");
  it("reads the outbox and the last result, with no failures meaning ok", async () => {
    const since: Date[] = [];
    const state = await readMailApi({
      now,
      outbox: {
        health: async (s) => {
          since.push(s);
          return { queued: 3, failedSince: 0 };
        },
      },
      lastStatus: async () => ({ status: "working", at: "2026-12-02T11:50:00Z" }),
    });
    expect(state).toEqual({
      queued: 3,
      failedLastHour: 0,
      last: { status: "working", at: "2026-12-02T11:50:00Z" },
      ok: true,
    });
    expect(since[0]?.toISOString()).toBe("2026-12-02T11:00:00.000Z");
  });

  it("is not ok with a failure in the last hour", async () => {
    const state = await readMailApi({
      now,
      outbox: { health: async () => ({ queued: 0, failedSince: 2 }) },
      lastStatus: async () => null,
    });
    expect(state).toMatchObject({ failedLastHour: 2, last: null, ok: false });
  });
});
