# End-to-end tests and timing

Two ways an end-to-end test passes alone and fails now and then in CI, both found in December 2026.

## A form filled before the page hydrates

A form with React's own fields (`value` and `checked` from state) is in the server's HTML, so
Playwright can fill it as soon as the page loads. If it does so before React has hydrated, hydration
puts the saved values back. Save then sends what was already saved, and a form that answers
"Nothing changed." (the instance notice, 124) never shows the toast the test waits for. WebKit on
CI's Linux runners hydrates late enough to hit it; Chromium on a laptop almost never does.

- **Wait for React before typing** into such a form: change something only React updates, such as a
  character count, inside `expect(async () => { … }).toPass()` (see `setNotice` in
  `e2e/notice.mobile.e2e.ts`), or click what only works once hydrated (`e2e/copy.e2e.ts`).
- **Make the setup step safe to repeat:** a retry runs on the same instance, after the failed
  attempt left it changed. Accept the "nothing changed" answer when what follows checks the result.
- A toast's text starts with a hidden label for screen readers (`OK:`), so match it with a plain
  substring or an unanchored pattern, never `^…$`.

## Dates from the seed, not from the test's clock

The seed dates its usage from the moment it runs (`seededAt` in `e2e/harness.ts`). A test that
works out "3 days ago" from its own clock is a day off when the run crosses midnight UTC between
the seed and the test. Work days out from the seed's moment: `usagePeakDay` in `e2e/users.ts` reads
it from the instance.
