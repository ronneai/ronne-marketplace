import { afterEach, describe, expect, it } from "vitest";
import { run } from "./cli.js";
import { newsletterBase, newsletterEmail, newsletterLocale } from "./newsletter.js";
import { type FakeIo, fakeIo, type Route } from "./testing.js";

let io: FakeIo;
afterEach(() => io?.cleanup());

const SUBSCRIBE = "POST /api/newsletter/subscribe";
const UNSUBSCRIBE = "POST /api/newsletter/unsubscribe-request";

const accepted: Route = () => ({ status: 202, json: { status: "check_inbox" } });

const sent = () => io.requests.map((r) => ({ method: r.method, path: r.path, body: r.body }));

describe("rmk newsletter, asking", () => {
  it("asks what to do, the address and a confirmation, then subscribes", async () => {
    io = fakeIo({ [SUBSCRIBE]: accepted }, { env: { LANG: "pt_BR.UTF-8" } });
    io.answers.push("1", "  Ana@Example.COM ", "y");
    const result = await run(["newsletter"], io);
    expect(result.exitCode).toBe(0);
    expect(io.questions).toEqual([
      "Subscribe or unsubscribe? [1] Subscribe  [2] Unsubscribe: ",
      "Email address: ",
      "Send a confirmation email to ana@example.com to subscribe it to Ronne AI's newsletter? [y/N] ",
    ]);
    expect(sent()).toEqual([
      {
        method: "POST",
        path: "/api/newsletter/subscribe",
        body: { email: "ana@example.com", locale: "pt" },
      },
    ]);
    expect(result.stdout).toContain("Check your inbox: click the link");
  });

  it("asks for an unsubscribe email the same way", async () => {
    io = fakeIo({ [UNSUBSCRIBE]: accepted });
    io.answers.push("unsub", "ana@example.com", "yes");
    const result = await run(["newsletter"], io);
    expect(result.exitCode).toBe(0);
    expect(io.questions[2]).toBe(
      "Send an email to ana@example.com with a link to unsubscribe it? [y/N] ",
    );
    expect(sent()).toEqual([
      {
        method: "POST",
        path: "/api/newsletter/unsubscribe-request",
        body: { email: "ana@example.com", locale: "en" },
      },
    ]);
    expect(result.stdout).toContain("if the address is subscribed, an email from Ronne AI");
  });

  it("asks again after an answer it doesn't understand, and an address that isn't one", async () => {
    io = fakeIo({ [SUBSCRIBE]: accepted });
    io.answers.push("3", "s", "not-an-address", "ana@example.com", "y");
    expect((await run(["newsletter"], io)).exitCode).toBe(0);
    expect(io.notices).toEqual([
      "Type 1 to subscribe or 2 to unsubscribe, or press Enter to stop.",
      "That doesn't look like an email address. Try again, or press Enter to stop.",
    ]);
    expect(io.requests).toHaveLength(1);
  });

  it("asks only what wasn't given", async () => {
    io = fakeIo({ [UNSUBSCRIBE]: accepted });
    io.answers.push("ana@example.com", "y");
    expect((await run(["newsletter", "unsubscribe"], io)).exitCode).toBe(0);
    expect(io.questions).toEqual([
      "Email address: ",
      "Send an email to ana@example.com with a link to unsubscribe it? [y/N] ",
    ]);
  });

  it("sends nothing when the person says no or presses Enter", async () => {
    for (const answers of [
      ["1", "ana@example.com", "n"],
      ["1", "ana@example.com", ""],
      [""],
      ["2", ""],
    ]) {
      io = fakeIo({ [SUBSCRIBE]: accepted, [UNSUBSCRIBE]: accepted });
      io.answers.push(...answers);
      const result = await run(["newsletter"], io);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe("Nothing was sent.\n");
      expect(io.requests).toEqual([]);
      io.cleanup();
    }
  });
});

describe("rmk newsletter, with every argument", () => {
  it("sends at once, without asking", async () => {
    io = fakeIo({ [SUBSCRIBE]: accepted });
    const result = await run(["newsletter", "subscribe", "ana@example.com"], io);
    expect(result.exitCode).toBe(0);
    expect(io.questions).toEqual([]);
    expect(io.requests[0]?.headers["user-agent"]).toMatch(/^rmk\/\d+\.\d+\.\d+/);
  });

  it("works without a terminal and answers in JSON", async () => {
    io = fakeIo({ [UNSUBSCRIBE]: accepted }, { interactive: false });
    const result = await run(["newsletter", "unsubscribe", "ana@example.com", "--json"], io);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ ok: true, action: "unsubscribe", sent: true });
  });

  it("never asks without a terminal or with --json: a missing argument is a usage error", async () => {
    for (const [argv, interactive] of [
      [["newsletter"], false],
      [["newsletter", "subscribe"], false],
      [["newsletter", "--json"], true],
    ] as const) {
      io = fakeIo({ [SUBSCRIBE]: accepted }, { interactive });
      const result = await run([...argv], io);
      expect(result.exitCode).toBe(2);
      expect(io.questions).toEqual([]);
      expect(io.requests).toEqual([]);
      io.cleanup();
    }
  });

  it("refuses an unknown action, an address that isn't one, and extra arguments", async () => {
    for (const argv of [
      ["newsletter", "join", "ana@example.com"],
      ["newsletter", "subscribe", "ana"],
      ["newsletter", "subscribe", "ana@example.com", "bob@example.com"],
    ]) {
      io = fakeIo({ [SUBSCRIBE]: accepted });
      expect((await run(argv, io)).exitCode).toBe(2);
      expect(io.requests).toEqual([]);
      io.cleanup();
    }
  });
});

describe("rmk newsletter, ronne.ai's answers", () => {
  const answer = async (route: Route) => {
    io = fakeIo({ [SUBSCRIBE]: route });
    return run(["newsletter", "subscribe", "ana@example.com", "--json"], io);
  };

  it("says when there were too many tries", async () => {
    const result = await answer(() => ({ status: 429, json: { error: "rate_limited" } }));
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error.code).toBe("rate_limited");
  });

  it("says when ronne.ai refuses the address", async () => {
    const result = await answer(() => ({ status: 400, json: { error: "invalid_email" } }));
    expect(JSON.parse(result.stdout).error.code).toBe("invalid_email");
  });

  it("says the newsletter isn't available on any other answer", async () => {
    const result = await answer(() => ({ status: 503, json: { error: "unavailable" } }));
    expect(JSON.parse(result.stdout).error).toMatchObject({ code: "unavailable", status: 503 });
  });

  it("says when ronne.ai can't be reached", async () => {
    io = fakeIo({});
    io.fetch = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const result = await run(["newsletter", "subscribe", "ana@example.com"], io);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("rmk couldn't reach www.ronne.ai");
  });
});

describe("the newsletter's address, language and site", () => {
  it("takes an address trimmed and lower-cased, and refuses what isn't one", () => {
    expect(newsletterEmail("  Ana@Example.COM\t")).toBe("ana@example.com");
    for (const bad of [
      "",
      "ana",
      "ana@",
      "@example.com",
      "ana@example",
      "a b@example.com",
      "a@b@c.com",
    ])
      expect(newsletterEmail(bad)).toBeNull();
    expect(newsletterEmail(`${"a".repeat(243)}@example.com`)).toBeNull();
    expect(newsletterEmail(`${"a".repeat(242)}@example.com`)).not.toBeNull();
  });

  it("writes in Portuguese or French when the terminal does, English otherwise", () => {
    expect(newsletterLocale({ LANG: "pt_BR.UTF-8" })).toBe("pt");
    expect(newsletterLocale({ LC_ALL: "fr_CA.UTF-8", LANG: "pt_BR" })).toBe("fr");
    expect(newsletterLocale({ LANG: "de_DE.UTF-8" })).toBe("en");
    expect(newsletterLocale({})).toBe("en");
  });

  it("goes to ronne.ai, or to RMK_NEWSLETTER_URL over https or on this computer", () => {
    expect(newsletterBase({})).toBe("https://www.ronne.ai");
    expect(newsletterBase({ RMK_NEWSLETTER_URL: "http://localhost:3000/x" })).toBe(
      "http://localhost:3000",
    );
    expect(newsletterBase({ RMK_NEWSLETTER_URL: "https://staging.ronne.ai" })).toBe(
      "https://staging.ronne.ai",
    );
    expect(() => newsletterBase({ RMK_NEWSLETTER_URL: "http://staging.ronne.ai" })).toThrow(
      /https/,
    );
    expect(() => newsletterBase({ RMK_NEWSLETTER_URL: "not a url" })).toThrow(/isn't an address/);
  });

  it("sends to RMK_NEWSLETTER_URL when it's set", async () => {
    io = fakeIo(
      { [SUBSCRIBE]: accepted },
      { env: { RMK_NEWSLETTER_URL: "http://127.0.0.1:3000" } },
    );
    let seen = "";
    const fetch = io.fetch;
    io.fetch = ((input: string, init?: RequestInit) => {
      seen = input;
      return fetch(input, init);
    }) as typeof globalThis.fetch;
    expect((await run(["newsletter", "subscribe", "ana@example.com"], io)).exitCode).toBe(0);
    expect(seen).toBe("http://127.0.0.1:3000/api/newsletter/subscribe");
  });
});
