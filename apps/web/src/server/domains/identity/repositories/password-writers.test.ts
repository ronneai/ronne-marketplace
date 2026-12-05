import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every mention of the `account` table, where passwords live (200), pinned file by file. A session
 * or token is kept only while its password is the account's, checked holding the account's row, so
 * every write that changes an existing password must hold that row first, or a check could miss it.
 *
 * This is a change detector, not a parser. A mention is the table's name as a whole quoted string
 * (in a Kysely call, a constant, `sql.table`, `upsert`, Better Auth's `model: "account"`) or in raw
 * SQL, anywhere in `apps/web`'s source or scripts. Each is pinned by its kind (the call it's in,
 * such as `selectFrom`, `updateTable`, `insertInto` or `deleteFrom`; raw SQL; or plain text), so
 * a new one, or a read or a comment swapped for a write, changes a file's list below and fails
 * until someone reads it and updates the list, saying in `MENTIONS` what it is. Prose that only
 * uses the word ("this account") isn't counted. The writers that change an existing password are
 * checked for their lock (`LOCKERS`).
 *
 * What a text check can't see, and the race tests (`*-race.db.test.ts`,
 * `session-password-binding.db.test.ts`) check by running the code instead: a lock taken on the
 * wrong transaction or another user's row, or a table name built at run time.
 */
const MENTIONS: Record<string, { kinds: string[]; what: string }> = {
  "src/server/db/migrations/0001_identity.ts": {
    kinds: ["createTable", "on"],
    what: "creates the table and its index",
  },
  "src/server/db/migrations/0047_account_rules.ts": {
    kinds: ["sql:from"],
    what: "a migration (191)",
  },
  "src/server/domains/identity/repositories/kysely-identity-repository.ts": {
    kinds: ["insertInto", "leftJoin", "leftJoin", "updateTable", "insertInto"],
    what: "setPassword's update and insert (holds the user row); insertUser's insert (a new account); two reads",
  },
  "src/server/domains/identity/repositories/better-auth-change-password.ts": {
    kinds: ["selectFrom", "updateTable"],
    what: "Change password's read and its update (holds the user row, only over the hash it checked)",
  },
  "src/server/domains/identity/repositories/kysely-sign-in-methods-repository.ts": {
    kinds: ["selectFrom", "selectFrom", "selectFrom", "selectFrom", "insertInto", "deleteFrom"],
    what: "four reads (orphanLinks counts a deleted provider's links); linkAccount's insert (a provider's account, password always null); unlink's delete (never the credential row) (192)",
  },
  "src/server/domains/identity/repositories/kysely-sso-repository.ts": {
    kinds: ["selectFrom", "selectFrom", "insertInto"],
    what: "two reads; linkAccount's insert (a provider's account, password always null)",
  },
  "src/server/domains/identity/repositories/kysely-email-change-repository.ts": {
    kinds: ["selectFrom", "selectFrom", "selectFrom"],
    what: "three reads: hasPassword (whether the credential row has one), passwordHash (the request's proof, read again in its transaction), emailOwner's links (197)",
  },
  "src/server/domains/identity/repositories/kysely-approval-repository.ts": {
    kinds: ["deleteFrom"],
    what: "deletes a refused account's rows (190)",
  },
  "src/server/domains/identity/repositories/kysely-erase-repository.ts": {
    kinds: ["deleteFrom"],
    what: "deletes an erased account's rows (103)",
  },
  "src/server/domains/identity/repositories/kysely-password-reset-repository.ts": {
    kinds: ["selectFrom"],
    what: "a read",
  },
  "src/server/domains/identity/repositories/kysely-scim-user-repository.ts": {
    kinds: ["selectFrom"],
    what: "a read",
  },
  "src/server/domains/identity/repositories/kysely-token-repository.ts": {
    kinds: ["selectFrom"],
    what: "a read holding the row (lockPasswordStill)",
  },
  "src/server/domains/identity/repositories/kysely-user-data-repository.ts": {
    kinds: ["selectFrom"],
    what: "a read",
  },
  "src/server/domains/identity/repositories/session-password-guard.ts": {
    kinds: ["selectFrom"],
    what: "a read holding the row (keepSession)",
  },
  "src/server/domains/identity/repositories/scim-user-repository.ts": {
    kinds: ["text"],
    what: "a comment",
  },
  "src/server/domains/identity/services/sign-in-methods.ts": {
    kinds: ["text", "text", "text"],
    what: "the audit's `via` value (192): link, unlink, a first password (written by setPassword)",
  },
  "src/server/domains/identity/services/identity-providers.ts": {
    kinds: ["text"],
    what: "a comment",
  },
  "src/server/domains/feedback/models/feedback.ts": {
    kinds: ["text"],
    what: "a feedback area's name",
  },
  "src/server/telemetry/sanitize.ts": { kinds: ["Set"], what: "a word it redacts" },
  "src/server/setup/rotate-secret.ts": { kinds: ["text"], what: "a message's word" },
  "src/server/backup/run-restore.ts": { kinds: ["text"], what: "a message's word" },
  "src/app/(app)/account/email/page.tsx": {
    kinds: ["getTranslations"],
    what: "the Account help topic",
  },
  "src/app/(app)/account/language/page.tsx": {
    kinds: ["getTranslations"],
    what: "the Account help topic",
  },
  "src/app/(app)/account/sign-in-methods/page.tsx": {
    kinds: ["getTranslations"],
    what: "the Account help topic",
  },
  "src/app/(app)/account/password/page.tsx": {
    kinds: ["getTranslations"],
    what: "the Account help topic",
  },
  "src/components/app-shell/MenuList.tsx": { kinds: ["t"], what: "the Account menu entry" },
  "src/components/app-shell/Sidebar.tsx": { kinds: ["t"], what: "the Account menu entry" },
  "src/components/help/Help.tsx": {
    kinds: ["docsHref", "docsHref", "docsHref", "docsHref", "docsHref", "docsHref", "docsHref"],
    what: "the Account help topic",
  },
  "src/components/help/topics.ts": { kinds: ["text", "text"], what: "the Account help topic" },
  "src/features/admin-users/UserPage.tsx": { kinds: ["u"], what: "the Account help topic" },
  "src/i18n/namespaces.ts": { kinds: ["text"], what: "the account messages' namespace" },
};

/**
 * The writers that change an existing password, by the exact header of their function (it must
 * appear once in the file), each holding the user row before its first write to `account`.
 */
const LOCKERS: { file: string; header: string }[] = [
  {
    file: "src/server/domains/identity/repositories/kysely-identity-repository.ts",
    header: "async setPassword(userId, passwordHash, now) {",
  },
  {
    file: "src/server/domains/identity/repositories/better-auth-change-password.ts",
    header: "export const changePasswordPlugin = (",
  },
];

/** apps/web: its source and its scripts. */
const ROOT = join(__dirname, "..", "..", "..", "..", "..");
const SKIP = new Set(["node_modules", ".next", "dist", "dist-scripts", "test-results", "data"]);

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIP.has(name) ? [] : sources(path);
    return /\.(?:ts|tsx|js|mjs)$/.test(name) && !/\.test\.(?:ts|tsx)$/.test(name) ? [path] : [];
  });
const files = [...sources(join(ROOT, "src")), ...sources(join(ROOT, "scripts"))];

/** The table's name as a whole string (`"account"`, `'public.account'`), or in raw SQL. */
const MENTION =
  /["'`](?:\w+\.)?account["'`]|\b(?:update|insert\s+into|replace\s+into|delete\s+from|from|join)\s+["'`]?(?:\w+\.)?account\b/gi;

/** A write to `account`, by Kysely (with or without an alias or schema) or raw SQL. */
const WRITE =
  /\.(?:updateTable|insertInto|replaceInto|mergeInto)\(\s*["'`](?:\w+\.)?account(?:\s+as\s+\w+)?["'`]|\b(?:update|insert\s+into|replace\s+into)\s+["'`]?(?:\w+\.)?account\b/i;

/** A mention's kind: raw SQL's verb, the call it's an argument of, or `text`. */
const kindOf = (text: string, match: RegExpMatchArray): string => {
  const at = match.index ?? 0;
  if (!/^["'`]/.test(match[0])) return `sql:${(match[0].split(/\s+/)[0] ?? "").toLowerCase()}`;
  const call = /\.?(\w+)\(\s*\[?\s*$/.exec(text.slice(Math.max(0, at - 40), at));
  return call?.[1] ?? "text";
};

/** The text without comments, so a lock in a comment doesn't count. */
const code = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, "");

describe("every mention of the account table (200)", () => {
  it("is pinned, file by file, with what it is", () => {
    const found: Record<string, string[]> = {};
    for (const path of files) {
      const text = readFileSync(path, "utf8");
      const kinds = [...text.matchAll(MENTION)].map((match) => kindOf(text, match));
      if (kinds.length > 0) found[relative(ROOT, path)] = kinds;
    }
    const pinned = Object.fromEntries(
      Object.entries(MENTIONS).map(([file, { kinds }]) => [file, kinds]),
    );
    expect(found).toEqual(pinned);
  });

  it("holds the account's row before the first write, in each writer that changes a password", () => {
    for (const { file, header } of LOCKERS) {
      // Without comments, nor strings that only spell a lock out.
      const text = code(readFileSync(join(ROOT, file), "utf8"))
        .replace(/`[^`]*forUpdate[^`]*`/g, "")
        .replace(/(["'])(?:(?!\1)[^\\\n]|\\.)*forUpdate(?:(?!\1)[^\\\n]|\\.)*\1/g, "");
      expect(text.split(header).length - 1, `${file}: "${header}" once`).toBe(1);
      const body = text.slice(text.indexOf(header));
      const write = body.search(WRITE);
      const lock = body.search(/forUpdate\(\s*(?:\w+\s*\.)?\s*selectFrom\("user"\)/);
      expect(write, `${file}: a write after "${header}"`).toBeGreaterThan(0);
      expect(lock, `${file}: no lock on the user row`).toBeGreaterThanOrEqual(0);
      expect(lock, `${file}: the lock comes after the write`).toBeLessThan(write);
    }
  });

  it("never goes through Better Auth's own password or account writes", () => {
    const endpoint = "(?:changePassword|setPassword|resetPassword|updatePassword)";
    const uses = [
      // `auth.api.setPassword`, `api["resetPassword"]`, `internalAdapter.updatePassword`
      new RegExp(`\\b(?:api|internalAdapter)\\s*(?:\\.|\\[\\s*["'\`])\\s*${endpoint}\\b`),
      // `const { setPassword } = auth.api`
      new RegExp(`\\{[^}]*\\b${endpoint}\\b[^}]*\\}\\s*=\\s*[\\w.]*\\b(?:api|internalAdapter)\\b`),
      // `(auth.api as any)["resetPassword"]`, `Reflect.get(auth.api, "setPassword")`
      new RegExp(`["'\`]${endpoint}["'\`]`),
      // The internal adapter's account writes
      /\binternalAdapter\s*\.\s*(?:updateAccount|linkAccount|createAccount)\b/,
      // `const a = auth.api`, `const ia = ctx.context.internalAdapter`: aliases the bans can't follow
      /=\s*[\w.]*\.(?:api|internalAdapter)\s*[;,\n)]/,
    ];
    const calls = files
      .filter((path) => !path.includes(join("identity", "testing")))
      .filter((path) => {
        const text = code(readFileSync(path, "utf8"));
        return uses.some((use) => use.test(text));
      });
    expect(calls.map((path) => relative(ROOT, path))).toEqual([]);
  });
});
