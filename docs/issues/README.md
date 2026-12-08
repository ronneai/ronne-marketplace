# Issues

Bugs reported on GitHub ([ronneai/ronne-marketplace/issues](https://github.com/ronneai/ronne-marketplace/issues))
that need more than a one-line fix get a folder here, worked like a feature in
[`docs/features`](../features/README.md):

- **One folder per issue:** `NNN-slug/`, where `NNN` is the GitHub issue number (no padding).
- **`SPEC.md`:** the report, then Goal, Scope, Behaviour, Edge cases, Documentation, Acceptance
  criteria, Decisions and Open questions. The header names the feature the fix belongs to.
- **`PLAN.md`:** the tasks in build order, each with *Done when:*, `[risky]` where it warrants an
  adversarial pass. Tick a task in the same change that completes it.
- **`WITNESS.md`:** the state-witness passes, as for features
  ([`docs/knowledge/state-witness.md`](../knowledge/state-witness.md)). `pnpm witness:check`
  checks every issue folder. A pull request from an outside contributor leaves its tasks unticked;
  the owner runs the witness and ticks them before merging
  ([CONTRIBUTING.md](../../CONTRIBUTING.md)).
- **Commits and pull requests:** `[type] #NNN: Description`, such as
  `[bugfix] #141: Try older versions when the newest conflicts`.
- When the fix ships, set its status below to the release, such as `fixed in 0.3.3`, and close the
  GitHub issue.

| Issue | Title | Feature | Status |
|---|---|---|---|
| [141](./141-resolver-backtracking/SPEC.md) ([#141](https://github.com/ronneai/ronne-marketplace/issues/141)) | The resolver tries an older version when the newest one in range conflicts | 020 | in progress (tasks 1–5 done; the docs in ronne-web `bugfix/marketplace-141-older-versions`; the release is the owner's) |
| [142](./142-submit-problems-on-save/SPEC.md) ([#142](https://github.com/ronneai/ronne-marketplace/issues/142)) | Saving shows the problems Submit would refuse | 013 | in progress (tasks 1–5 done; the docs in ronne-web `bugfix/marketplace-142-problems-on-save`; the release is the owner's) |
| [143](./143-dependency-menu-range/SPEC.md) ([#143](https://github.com/ronneai/ronne-marketplace/issues/143)) | The dependency menu shows the range it writes, and offers an exact pin | 089 | in progress (tasks 1–4 done; the docs in ronne-web `bugfix/marketplace-143-dependency-range`; the release is the owner's) |
| [144](./144-website-run-it-ports/SPEC.md) ([#144](https://github.com/ronneai/ronne-marketplace/issues/144)) | The website's "Run it" uses port 7650 and gives the `npx` start | 088 | in progress (tasks 1–3 done in ronne-web `bugfix/marketplace-144-run-it`; task 4, the release, is the owner's) |
| [147](./147-forgot-password-command/SPEC.md) ([#147](https://github.com/ronneai/ronne-marketplace/issues/147)) | The sign-in page names the reset command for how the instance was installed | 006 | in progress (tasks 1–4 done; the docs in ronne-web `bugfix/marketplace-147-reset-command`; the release is the owner's) |
| [148](./148-setup-done-page/SPEC.md) ([#148](https://github.com/ronneai/ronne-marketplace/issues/148)) | The finished setup page stops saying the instance isn't set up | 036 | in progress (task 1 done; the release is the owner's) |
| [222](./222-windows-foreground/SPEC.md) ([#222](https://github.com/ronneai/ronne-marketplace/issues/222)) | `rmk-server` runs on Windows again, in a terminal, without a service | 121 | in progress (the docs in ronne-web `bugfix/marketplace-222-windows`; tasks 1–4 done; the release is the owner's) |
| [293](./293-semantic-sends-on-switch/SPEC.md) ([#293](https://github.com/ronneai/ronne-marketplace/issues/293)) | The semantic choice says where the files go, as the form stands | 135 | in progress (tasks 1–2 done; the docs in ronne-web `bugfix/marketplace-293-semantic-warning`; the release is the owner's) |
| [307](./307-two-factor-deadlock/SPEC.md) ([#307](https://github.com/ronneai/ronne-marketplace/issues/307)) | Two attempts at once at the second step get the true answer on MySQL | 105 | in progress (tasks 1–3 done; the report to Better Auth and the release are the owner's) |
| [315](./315-node-22-14-minimum/SPEC.md) ([#315](https://github.com/ronneai/ronne-marketplace/issues/315)) | The minimum Node.js is 22.14, where rmk-server's database driver loads | 082 | in progress (tasks 1–3 done; the release is left) |
| [337](./337-sessions-never-extended/SPEC.md) ([#337](https://github.com/ronneai/ronne-marketplace/issues/337)) | A session made for a day is never extended, whatever the cookies say | 106 | in progress (tasks 1–2 done; the docs in ronne-web `bugfix/marketplace-337-sessions`; the release is the owner's) |
