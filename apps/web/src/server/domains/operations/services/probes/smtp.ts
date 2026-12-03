import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";
import type { Resolver } from "../../../../net/endpoint";
import { pinnedLookup } from "../../../../net/pinned-lookup";
import { checkSmtpHost } from "../../../mail/models/smtp-host";
import { resolveAll } from "../../../mail/repositories/transports/smtp";
import { codeOfError } from "./health-request";
import type { Probe, ProbeCode, ProbeOutcome, ProbeSource } from "./probe";
import { PROBE_DEADLINE_MS } from "./probe";

/** A greeting and an EHLO answer are short; a server sending more isn't one. */
const MAX_REPLY_BYTES = 8 * 1024;

export type SmtpProbeDeps = {
  resolve?: Resolver;
  /** Extra trusted certificates, for tests. */
  ca?: string;
  timeoutMs?: number;
};

/**
 * Talks to the server as far as `EHLO` and says `QUIT`: nothing else is ever sent. No `AUTH`, no
 * `STARTTLS`, no `MAIL FROM`, so no user name, password or message goes out (203).
 */
const talk = (open: () => Socket, signal: AbortSignal, timeoutMs: number): Promise<ProbeOutcome> =>
  new Promise<ProbeOutcome>((resolve) => {
    const started = Date.now();
    let settled = false;
    let stage: "greeting" | "ehlo" | "quit" = "greeting";
    let answeredIn: number | null = null;
    let buffer = "";
    const socket = open();
    const done = (outcome: ProbeOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      socket.destroy();
      resolve(outcome);
    };
    const fail = (code: ProbeCode) => done({ ok: false, code });
    // Answered but QUIT unanswered: the server was reached, and that is what is checked.
    const timer = setTimeout(
      () => (answeredIn !== null ? done({ ok: true, latencyMs: answeredIn }) : fail("timeout")),
      timeoutMs,
    );
    const onAbort = () => fail("timeout");
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    socket.on("error", (error) => fail(codeOfError(error)));
    // A server that hangs up: nothing said is refused; something that wasn't a reply isn't SMTP.
    socket.on("close", () =>
      answeredIn !== null
        ? done({ ok: true, latencyMs: answeredIn })
        : fail(buffer === "" ? "refused" : "unexpected_answer"),
    );
    socket.on("data", (chunk: Buffer) => {
      // The server's answer to QUIT (or any reply) ends the visit: it has read what was sent.
      if (stage === "quit" && answeredIn !== null) return done({ ok: true, latencyMs: answeredIn });
      buffer += chunk.toString("latin1");
      if (buffer.length > MAX_REPLY_BYTES) return fail("unexpected_answer");
      // Every line of a reply starts with three digits; anything else is not an SMTP server.
      const complete = buffer.split("\r\n").slice(0, -1);
      if (complete.some((line) => !/^\d{3}[ -]/.test(line) && line !== ""))
        return fail("unexpected_answer");
      // A reply ends at its last line: three digits and a space (earlier lines have a hyphen).
      const lines = buffer.split("\r\n");
      const last = lines.length >= 2 ? lines[lines.length - 2] : undefined;
      if (last === undefined || !/^\d{3}( |$)/.test(last)) return;
      const code = last.slice(0, 3);
      buffer = "";
      if (stage === "greeting") {
        if (code !== "220") return fail("unexpected_answer");
        stage = "ehlo";
        socket.write("EHLO localhost\r\n");
        return;
      }
      if (code !== "250") return fail("unexpected_answer");
      answeredIn = Date.now() - started;
      stage = "quit";
      socket.write("QUIT\r\n");
    });
  });

/**
 * The mail server when the setup is SMTP (203): connect to the addresses `checkSmtpHost` allows
 * (checked again now, as DNS can change), read the greeting, `EHLO`, `QUIT`. On port 465 the TLS
 * handshake comes first and the certificate is verified against the host, as sending does.
 */
export const smtpServer = (deps: SmtpProbeDeps = {}): ProbeSource => ({
  kind: "mail_smtp",
  configured: ({ mail }) => {
    if (!mail) return [];
    const probe: Probe = {
      kind: "mail_smtp",
      id: "mail_smtp",
      run: async (signal) => {
        // The name lookup is inside the deadline and stops with the signal, like the connection.
        const budget = deps.timeoutMs ?? PROBE_DEADLINE_MS;
        const checked = await new Promise<Awaited<ReturnType<typeof checkSmtpHost>> | null>(
          (resolve) => {
            const timer = setTimeout(() => resolve(null), budget);
            const stop = () => resolve(null);
            signal.addEventListener("abort", stop, { once: true });
            if (signal.aborted) stop();
            checkSmtpHost(mail.host, {
              allowedHosts: mail.allowedHosts,
              resolve: deps.resolve ?? resolveAll,
            })
              .catch(() => null)
              .then((result) => {
                clearTimeout(timer);
                signal.removeEventListener("abort", stop);
                resolve(result);
              });
          },
        );
        if (!checked) return { ok: false, code: "timeout" };
        if (!checked.ok)
          return { ok: false, code: checked.problem === "unresolved" ? "dns" : "not_allowed" };
        const lookup = checked.addresses ? pinnedLookup(checked.addresses) : undefined;
        const host = checked.host;
        return talk(
          () =>
            mail.tls === "tls"
              ? tlsConnect({
                  host,
                  port: mail.port,
                  servername: /^[\d.:]+$/.test(host) ? undefined : host,
                  ...(lookup ? { lookup } : {}),
                  ...(deps.ca ? { ca: deps.ca } : {}),
                })
              : netConnect({ host, port: mail.port, ...(lookup ? { lookup } : {}) }),
          signal,
          deps.timeoutMs ?? PROBE_DEADLINE_MS,
        );
      },
    };
    return [probe];
  },
});
