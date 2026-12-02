# Mobile layout

The web app works on phones and tablets (M10). The rules are in
[032's spec, "Phones and tablets"](../features/web-ui/032-design-system/SPEC.md); this note is how to
follow them and how to check them. The work is planned in
[065](../features/web-ui/065-mobile-foundations/SPEC.md)–[075](../features/web-ui/075-mobile-sign-off/SPEC.md).

## The rules, in short

- Phone below `sm` (640px), tablet `sm`–`lg`, desktop from `lg` (1024px). Supported from 360px.
- The page never scrolls sideways. Wide things scroll inside their own frame.
- On a coarse pointer: 44px tap areas and 16px form fields. Everywhere: no target under 24px.
- Nothing only on hover: no answer that lives only in a `title`.
- `dvh`, not `vh`; safe-area padding on fixed and sticky edges.
- On phones the page scrolls, not boxes inside it.

## How

- **Touch sizes without changing desktop:** Tailwind's `pointer-coarse:` variant, such as
  `h-9 pointer-coarse:h-11` or `text-sm pointer-coarse:text-base`. It follows the *primary*
  pointer, so a laptop with a touch screen stays dense, and an iPad is coarse.
- **A bigger tap area around a small control:** `touch-hit` (067, `globals.css`) adds an invisible
  area of at least 44×44px, centred, on a coarse pointer only. It uses `::after` and makes the
  control `relative`, so don't combine it with another `after:` (a stretched row link). Check the
  area doesn't cover a neighbour's.
- **Fields:** use `inputClasses` / `selectClasses`, or `touchFieldClasses` for a field that styles
  itself; `src/touch-rules.test.ts` fails on any other text field.
- **Safe areas:** `pt-safe`, `pb-safe` and `px-safe` (in `globals.css`) set the padding to the
  device's inset (0 on a screen without one). Put them on an edge's outer element with no padding
  of its own and keep the usual padding on the element inside, as `AppShell`'s header, content and
  footer do. They only matter because the viewport has `viewport-fit=cover`, which also means any
  new full-width fixed or sticky element needs them.
- **Heights:** `min-h-dvh`, `h-dvh`, `max-h-[calc(100dvh-…)]`. `100vh` on iOS Safari includes
  the area behind the toolbar.

## Checking it

- **Projects:** `pnpm test:e2e` runs the phone and tablet projects next to the desktop one:
  - `phone`: Chromium as a Pixel 7.
  - `phone-webkit`: WebKit as an iPhone 15, so iOS Safari behaviour shows up.
  - `tablet`: Chromium at 768×1024 with touch.
  They only run `*.mobile.e2e.ts` files. On a pull request CI runs only `phone-webkit`: `phone`
  and `tablet` run on `main`, every night and in releases ([test-runs.md](test-runs.md)), so a
  layout that breaks only on them shows there, not on the pull request. To run one project: `pnpm --filter @ronneai/web exec
  playwright test --project phone` after a build. The first time, run
  `pnpm --filter @ronneai/web exec playwright install chromium webkit`.
- **The sweep** (`e2e/mobile-sweep.mobile.e2e.ts`) opens every page in `e2e/pages.ts` as each role,
  at the project's size and at 360px and 320px. It fails when the document scrolls sideways, and
  names the page and the widest element that sticks out. A unit test makes `pages.ts` list every
  `page.tsx`, so a new page can't be left out.
- **`EXPECTED_FAILURES`** in the sweep lists pages that still fail, each with the feature that fixes
  it. Fix a page, remove its entry. An entry for a page that now passes fails the sweep too, so the
  list can't go stale.
- **Reports:** the sweep's last test writes `overflow.txt` (every failure, listed or not) and
  `touch-targets.txt` (controls under 44px at the device's width, `(<24)` marks the ones under
  24px) into `apps/web/test-results/mobile-sweep…-<project>/`. CI uploads them as the
  `mobile-sweep-reports` artifact. The tap targets are a report until 075 makes them a failure.
- **Sign-ins:** each project signs in with its own users (`mobileRoot`, `mobileModerator`,
  `mobileMember` per project in `e2e/users.ts`), because of the per-email sign-in limit
  ([e2e-sign-in-limit.md](./e2e-sign-in-limit.md)).

## Absolute boxes escape a scrolling frame

A frame with `overflow-x: auto` only clips an absolutely positioned child if the frame (or
something between them) is positioned. Screen-reader text (`sr-only`) is absolute, so a count's
"waiting" label inside the scrolling main nav widened every page by 12px on a phone until the nav
got `relative`. When a scrolling strip holds `sr-only` text or anything absolute, make the strip
`relative`. The sweep follows the same rule, so it names the `span.sr-only` when this happens.

## Focus after a dialog closes, in Safari

A native `<dialog>` puts focus back on what had it before `showModal()`. Safari (and the
`phone-webkit` project) doesn't focus a button when it's clicked or tapped, so after a dialog
opened by a tap closes, focus goes nowhere. When focus must come back to the opener (066's Menu),
keep a ref to the button and focus it when the dialog closes; the test that catches it is
`toBeFocused()` in a `*.mobile.e2e.ts`, which only fails in WebKit.

## Reading a sweep failure

`/catalogue as member at 320px: page is 412px wide; widest: select[name=scope] (412px)` means the
element named grows past the viewport. Look for a fixed width, a `min-w-*`, a `whitespace-nowrap`
on long text, or a grid track that isn't `minmax(0,1fr)`. When the element is inside a flex row,
the row's child usually needs `min-w-0`.

## Seen on devices

**2026-10-02 (065), before the M10 fixes.** An instance from the e2e harness (`prepareInstance`,
seeded) on port 4310; the iPhone 17 Pro simulator (iOS 26 Safari, `xcrun simctl openurl`) and the
Pixel 7 Pro emulator (Chrome, `adb reverse tcp:4310 tcp:4310`, typing with `adb shell input`).

- **iOS Safari, sign-in:** fits, no zoom on load, the cards stack. Safari's toolbar floats over
  the bottom of the page, so a bottom bar (067's `BottomBar`) needs the bottom safe-area padding.
  Signing in on the simulator needs typing, which `simctl` can't do; the flows behind sign-in were
  checked on Android and in the WebKit project.
- **Android Chrome, signed in as root:** what the projects and the audit predicted:
  - the header shows "Catalogue  Submissio…" and nothing says Reviews, Admin and Docs are there (066);
  - the item tabs run off the right edge (066, 071);
  - install commands are cut off, with a thin scrollbar under them (067, 071);
  - **a swipe that starts on the dependency canvas pans the graph, and the page doesn't scroll**
    (071); the automated projects don't check this yet, 071 adds the test;
  - the review queue's tabs wrap and its filters stack: fine.
- **Keyboard order on sign-in:** Tab goes email → "Forgot?" → password, so a phone keyboard's
  "next" key lands on "Forgot?" before the password (074 checks it with the `autocomplete` work).
- **What the automated projects can't see:** the browser's own toolbars over the page, password
  manager prompts, and real touch gestures on canvases. Repeat this pass in 075.

## Code in the Documentation

- **An `<Example>` in a list item widens the page.** A `<pre>` scrolls inside its own frame where it's
  a grid item (`overflow-x-auto` lets it shrink), but inside an `<li>` its width becomes the
  item's, and the list's. Put examples after the list (086 did, for the Windows service).
- **A long `<Code>` with no hyphen or space can't wrap**, and a Windows path is one: at 320px,
  `C:\ProgramData\RonneAI\Marketplace\data` stuck out 15px. Add `<wbr />` after its separators;
  tests that look for the path drop them first (`replaceAll("<wbr/>", "")`).

## Long names and dialogs (115)

Names can be 64 characters with no hyphen to break at, and a dialog sits in the DOM where it's
opened, so it inherits from its trigger's container. Three things made the Move dialog scroll
sideways and hide its buttons:

- **Inherited `white-space: nowrap`.** A table cell kept its icon buttons on one line with
  `whitespace-nowrap`, and the dialog inside it couldn't wrap. Keep buttons on one line with
  `flex-nowrap`, never `whitespace-nowrap` around a dialog; `Dialog` resets `white-space` itself.
- **A word longer than its line.** `Dialog` sets `overflow-wrap: anywhere`; elsewhere, give a long
  name (`font-mono` lines, filter chips) `[overflow-wrap:anywhere]` and its box `min-w-0`.
- **A `<select>` with a long option.** It's as wide as its longest option, and WebKit still
  counts that width in the box around it even once the select fits: on macOS `overflow-hidden`
  stops it, on Linux (where CI runs) only layout and paint containment, `appearance: none` or a
  clipping wrapper do. `selectClasses` has `min-w-0 overflow-hidden contain-layout contain-paint`;
  a form grid that holds one uses `grid-cols-[minmax(0,1fr)]`.

**WebKit on Linux differs from WebKit on macOS**, and CI runs Linux. To run a phone-webkit test in
Linux's WebKit from a Mac, start Playwright's own image (from Microsoft's registry, not Docker Hub)
as a browser server, at the version the repository uses, and point the tests at it:

```sh
docker run -d --rm --name pw-linux -p 3333:3333 --init mcr.microsoft.com/playwright:v1.63.0-noble \
  /bin/sh -c "npx -y playwright@1.63.0 run-server --port 3333 --host 0.0.0.0"
cd apps/web && PW_TEST_CONNECT_WS_ENDPOINT=ws://127.0.0.1:3333/ \
  PW_TEST_CONNECT_EXPOSE_NETWORK='<loopback>' npx playwright test move-scope --project=phone-webkit
```

The app still runs on the Mac; `<loopback>` lets the browser in the container reach it.

The phone sweep's overflow check leaves what's inside a scrolling box to the box, so it can't see
a dialog's body scroll sideways: check that body itself (`noSideScroll` in `e2e/move-scope.ts`),
with the longest names, at 360 and 320, and in WebKit, which is the only engine that catches the
select.

## Tables: a column without a width needs a minimum

A `table-fixed` table gives its fixed-width columns (`w-48`, …) their width and the column without
one what's left. On a phone the fixed ones alone can be wider than the screen, and the flexible
column, usually the name, got 0px: the Reviews queue's item, Admin › Users' email, My
submissions' item and the Workspaces description were all invisible. Nothing overflowed, so the
sideways-scroll check didn't see it.

`DataTable` now sets the table's minimum width to its columns' widths, each column without one
counting `FLEXIBLE_MIN_REM` (10rem), and leaves out `hideOnMobile` columns below `sm`; a narrower
screen scrolls the table inside its panel. The phone sweep's `squeezedColumns` fails on any column
with a header under 32px, so a table that bypasses `DataTable` is caught too.
