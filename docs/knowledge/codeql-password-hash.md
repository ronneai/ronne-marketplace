# Hashes that look like passwords

CodeQL's `js/insufficient-password-hash` (high) fails a pull request when it thinks a password
reaches a fast hash: `createHash`, `createHmac`, plain SHA-256. It decides what's a password from
**names**: a property or variable called `password`, or what a function named for a password
returns. It can't tell that the value is already an argon2 hash, or a random token.

It has fired twice on the identity domain:

- **#334 (194):** the reset flow's token, a random value, went through functions named
  `…PasswordReset`, and its plain SHA-256 was flagged. The token is now an HMAC-SHA256 under a key
  derived from `AUTH_SECRET`, and the entry points are `requestReset` and `completeReset`.
- **#336 (200):** the fingerprint of a stored hash (an HMAC that tells two stored passwords apart)
  was named `passwordFingerprint` and fed `account.password`. It's now `hashFingerprint`
  (`identity/models/hash-fingerprint.ts`), and the stored hash is read as `password as stored`.
  The rename alone didn't clear it: the flow CodeQL reported started in a **test**
  (`password-checks.db.test.ts` returned `row.password` into the fingerprint). Tests are
  scanned like everything else.

**How to apply:**

- Never let a value named `password` reach `createHash`/`createHmac`, even when it's a stored
  hash: read the column under another name (`.select("password as stored")`) and name the
  function for what it takes (`hashFingerprint`, not `passwordFingerprint`).
- Name callback parameters that carry a password for what they are to the code (`typed`), when
  what they return flows into an HMAC.
- A real password is hashed with argon2id only (`argon2-password-hasher.ts`); a fast hash or HMAC
  is for tokens, codes and fingerprints, never for a password.
- To find the alert: `gh api "repos/<owner>/<repo>/code-scanning/alerts?ref=refs/pull/<n>/merge&state=open"`
  names the sink's file and line. The source can be anywhere, tests included: read the flow
  from the analysis rather than guessing. `gh api ".../code-scanning/analyses?ref=refs/pull/<n>/merge"`
  gives the analysis id; `gh api -H "Accept: application/sarif+json" ".../code-scanning/analyses/<id>"`
  returns SARIF, whose result for the rule has `codeFlows` listing each step, source first.
