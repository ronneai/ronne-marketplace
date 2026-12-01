# Redirects CodeQL flags as unvalidated

CodeQL's `js/server-side-unvalidated-url-redirection` ("Server-side URL redirect", severity
**medium**) fires when a value from an incoming request reaches a response's `Location` header. It
fires in test files too: alert #45 (2026-12-01) was a fake git server in
`apps/web/src/server/git/git-http.test.ts` that redirected to `${req.url}x` to test that the client
stops after three redirects.

## What to do

- **In a test's fake server**, redirect to fixed paths or a counter (`/hop-1`, `/hop-2`), never to
  a value built from `req.url`, a header or the body. The test proves the same thing.
- **In app code**, a redirect target is either a fixed path or checked against a list of allowed
  paths first (`safeNextPath` in `apps/web/src/server/domains/identity/models/route-guard.ts` does this for `next`).
