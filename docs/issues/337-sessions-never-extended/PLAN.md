# #337 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it.

## Tasks

- [x] **1. The refresh asks the session's row** `[risky]`. `mayExtendSession` and a
  `session.update.before` hook in `better-auth.ts`: an expiry change for a session made for a day or
  less keeps the row's expiry; none when the session isn't found (`false`). Tests in
  `session-extension.db.test.ts`. *Done when:* criteria 1–4 hold; the identity domain's tests pass.
- [x] **2. Documentation.** The Known limit paragraph removed from the website's Authentication
  topic in en, pt and fr (ronne-web `bugfix/marketplace-337-sessions`); 106's spec says the server
  decides. *Done when:* criterion 5 holds; the website's docs tests pass.
