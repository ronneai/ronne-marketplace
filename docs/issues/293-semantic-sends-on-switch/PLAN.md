# #293 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it.

## Tasks

- [x] **1. The choice and the warning follow the form** `[risky]`. `scanDestination` and the
  changed `confirmsSemantic` in `SemanticConfirm.tsx`; `defaultHost` in the setup's provider list
  (`providerFields`, `scanSetup`); `ProviderFields`' `onDraft`; the form uses both; the new and
  reworded messages in en, pt and fr. Tests in `scan.test.tsx`, `scan-wiring.test.tsx` and
  `scan-destination.test.tsx`, a happy-dom test that picks a provider and types. *Done when:*
  criteria 1–5 hold; the tab's tests pass.
- [x] **2. Documentation.** The website's Semantic analysis section, in en, pt and fr, in a
  ronne-web branch `bugfix/marketplace-293-semantic-warning`. *Done when:* criterion 6 holds; the
  website's docs tests pass.
