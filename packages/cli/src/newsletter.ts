import { rmkVersion } from "./api.js";
import { RmkError, usage } from "./errors.js";
import type { Io } from "./io.js";
import type { Output } from "./output.js";

/**
 * `rmk newsletter [subscribe | unsubscribe] [<email>]` (feature 212): subscribes an address to
 * Ronne AI's newsletter on ronne.ai, or asks for it to be removed. Both only send an email: the
 * address is added once its owner confirms from that email, and removed once they press
 * Unsubscribe in theirs, so nobody can subscribe or remove someone else. This is the only command
 * that reaches ronne.ai, and only when it runs; nothing else of rmk's goes there.
 */
export const NEWSLETTER_URL = "https://www.ronne.ai";

export type NewsletterAction = "subscribe" | "unsubscribe";

const ACTIONS: readonly NewsletterAction[] = ["subscribe", "unsubscribe"];

/** The longest address the newsletter keeps (RFC 5321's path limit), as ronne.ai checks it. */
export const EMAIL_MAX = 254;

/** Trimmed and lower-cased, as ronne.ai stores it; null when it doesn't look like an address. */
export const newsletterEmail = (typed: string): string | null => {
  const email = typed.trim().toLowerCase();
  if (email.length === 0 || email.length > EMAIL_MAX) return null;
  // One @, something on each side, a dot in the domain, no spaces or control characters.
  return /^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u.test(email) ? email : null;
};

/** The emails' language: pt or fr from the terminal's locale, English otherwise. */
export const newsletterLocale = (env: Record<string, string | undefined>): "en" | "pt" | "fr" => {
  const tag = (env.LC_ALL || env.LC_MESSAGES || env.LANG || "").toLowerCase();
  if (tag.startsWith("pt")) return "pt";
  if (tag.startsWith("fr")) return "fr";
  return "en";
};

/**
 * Where the newsletter lives: ronne.ai, or `RMK_NEWSLETTER_URL` for a test or a local copy of the
 * website. Plain `http://` only for this computer, so an address never crosses a network unencrypted.
 */
export const newsletterBase = (env: Record<string, string | undefined>): string => {
  const typed = env.RMK_NEWSLETTER_URL?.trim();
  if (!typed) return NEWSLETTER_URL;
  let url: URL;
  try {
    url = new URL(typed);
  } catch {
    throw usage(`RMK_NEWSLETTER_URL isn't an address: ${typed}`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    throw usage("RMK_NEWSLETTER_URL must be https://, or http:// on this computer.");
  return url.origin;
};

const PATHS: Record<NewsletterAction, string> = {
  subscribe: "/api/newsletter/subscribe",
  unsubscribe: "/api/newsletter/unsubscribe-request",
};

const CHECK_INBOX: Record<NewsletterAction, string> = {
  subscribe:
    "Check your inbox: click the link in the email from Ronne AI to confirm. Nothing is sent to an address that's already subscribed.",
  unsubscribe:
    "Check your inbox: if the address is subscribed, an email from Ronne AI has a link to unsubscribe it.",
};

/** Asks until a choice is made; an empty answer stops. */
const askAction = async (io: Io): Promise<NewsletterAction> => {
  for (;;) {
    const answer = (await io.prompt("Subscribe or unsubscribe? [1] Subscribe  [2] Unsubscribe: "))
      .trim()
      .toLowerCase();
    if (answer === "") throw new RmkError("Nothing was sent.", 1, "cancelled");
    if (answer === "1" || "subscribe".startsWith(answer)) return "subscribe";
    if (answer === "2" || "unsubscribe".startsWith(answer)) return "unsubscribe";
    io.notice?.("Type 1 to subscribe or 2 to unsubscribe, or press Enter to stop.");
  }
};

const askEmail = async (io: Io): Promise<string> => {
  for (;;) {
    const typed = await io.prompt("Email address: ");
    if (typed.trim() === "") throw new RmkError("Nothing was sent.", 1, "cancelled");
    const email = newsletterEmail(typed);
    if (email) return email;
    io.notice?.("That doesn't look like an email address. Try again, or press Enter to stop.");
  }
};

const askYes = async (io: Io, question: string): Promise<boolean> =>
  ["y", "yes"].includes((await io.prompt(question)).trim().toLowerCase());

/** The answer's error code, when ronne.ai sent one. */
const errorCode = async (response: Response): Promise<string | null> => {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body.error === "string" ? body.error : null;
  } catch {
    return null;
  }
};

export const newsletterCommand = async (
  io: Io,
  args: { values: Record<string, unknown>; positionals: string[] },
  out: Output,
): Promise<void> => {
  const [first, typedEmail, ...extra] = args.positionals;
  if (extra.length > 0) throw usage("Usage: rmk newsletter [subscribe | unsubscribe] [<email>]");
  if (first !== undefined && !ACTIONS.includes(first as NewsletterAction))
    throw usage(
      `rmk newsletter doesn't have \`${first}\`. Usage: rmk newsletter [subscribe | unsubscribe] [<email>]`,
    );
  const base = newsletterBase(io.env);
  const asking = io.interactive && !out.json;

  let action = first as NewsletterAction | undefined;
  if (!action) {
    if (!asking)
      throw usage(
        "Say what to do: rmk newsletter subscribe <email> or rmk newsletter unsubscribe <email>.",
      );
    action = await askAction(io);
  }

  let email: string;
  if (typedEmail !== undefined) {
    const checked = newsletterEmail(typedEmail);
    if (!checked) throw usage("That doesn't look like an email address.");
    email = checked;
  } else {
    if (!asking) throw usage(`Give the address: rmk newsletter ${action} <email>.`);
    email = await askEmail(io);
  }

  // Asked only when rmk asked the rest: a command with every argument is the person's answer.
  if (asking && (first === undefined || typedEmail === undefined)) {
    const question =
      action === "subscribe"
        ? `Send a confirmation email to ${email} to subscribe it to Ronne AI's newsletter? [y/N] `
        : `Send an email to ${email} with a link to unsubscribe it? [y/N] `;
    if (!(await askYes(io, question))) throw new RmkError("Nothing was sent.", 1, "cancelled");
  }

  let response: Response;
  try {
    response = await io.fetch(`${base}${PATHS[action]}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": `rmk/${rmkVersion()}`,
      },
      body: JSON.stringify({ email, locale: newsletterLocale(io.env) }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new RmkError(
      `rmk couldn't reach ${new URL(base).host}. Check the connection, or subscribe on https://www.ronne.ai.`,
      1,
      "unreachable",
    );
  }

  out.set("action", action);
  if (response.ok) {
    out.set("sent", true);
    out.say(CHECK_INBOX[action]);
    return;
  }
  const code = await errorCode(response);
  if (response.status === 429 || code === "rate_limited")
    throw new RmkError("Too many tries. Wait an hour and try again.", 1, "rate_limited");
  if (response.status === 400 || code === "invalid_email")
    throw new RmkError("That doesn't look like an email address.", 1, "invalid_email");
  throw new RmkError(
    "The newsletter isn't available right now. Try again later.",
    1,
    "unavailable",
    { status: response.status },
  );
};
