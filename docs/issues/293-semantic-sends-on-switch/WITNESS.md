# #293 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it (one adversarial pass). The record lands here, in the same commit as the task. How it
works: [state-witness.md](../../knowledge/state-witness.md).

## Task 1 — The choice and the warning follow the form

Witnessed: 2026-12-08 12:06 EST, by a fresh agent (adversarial). Commit: 537eacad + uncommitted diff (apps/web/AGENTS.md ignored). Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | No provider saved: picking one makes Static and semantic name it and its own host, and choosing it shows the warning naming both, before any Save (crit. 1) | yes | confirmed | `scan-destination.test.tsx` "says where the files go…" passes. Mutation M2 (drop `onDraft={setTyped}`) → 4 tests fail. M4 (`defaultHost: null`) → 4 fail |
| 2 | Without a usable endpoint (none typed, or not a URL), the choice and the warning say "at the endpoint entered above" (crit. 1) | yes | confirmed | Test "follows the endpoint as it's typed" passes (openai_compatible: none, then `llm.example.com`, then "not a url"). M9 (ignore `needsEndpoint`) → the ollama case fails. A browser-only host from a tab or backslash (`https://a.com\t@evil.com`) is refused at Save (`AMBIGUOUS` in `server/net/endpoint.ts`) |
| 3 | With semantic saved, another provider or another endpoint host warns and names the new one; a model-only change doesn't (crit. 2) | yes | confirmed | Test "warns when semantic is saved…" and the `confirmsSemantic` unit cases pass. M3 (drop the name and host comparison) → 2 fail. Hosts compare as WHATWG reads them (`LLM.Example.com:443` gives the same host) |
| 4 | The host the page names is the host the server uses (`scanProvider`) for the same values | yes | partly | For stored or environment values it matches: probe 2, 16 cases (environment anthropic and openai with a base URL, settings openai with and without endpoint, ollama, azure, nv_build, IPv6 compat), `scanDestination` over the stored setup has the same `name` and `host` as `scanSetup(...).provider`. **After a refresh it doesn't:** the form's `typed` is never reset while `ProviderFields` remounts from what's stored. Probe 1 → endpoint field `""`, page "sent to openai at proxy.example.com (m1)", Save would use api.openai.com. Probe 3 → field `https://two.example.com/v1`, page and warning name `one.example.com` |
| 5 | An unchanged form shows the same text as before for a saved or environment provider, and no warning (crit. 3) | yes | confirmed | Probe 2 renders HEAD's `SkillScanForm` (`git show`) beside the new one for the 16 cases, static and semantic saved: the semantic text is identical and there's no warning in every case |
| 6 | Edge cases: an unusable setup (unreadable key) names the provider and doesn't warn; semantic saved with the provider set to None gives the generic hint and no warning | yes | confirmed | Probe 2 `-t edge` → 2 passed (key sealed with another secret: `stored.key` "unreadable", server provider null, text "sent to openai at api.openai.com (m)", no warning). M8b (`savedDestination = scanner.provider`) → 1 tab test fails |
| 7 | The generic hint says the files leave the server in en, pt and fr; the new messages have the same placeholders in each (crit. 4) | yes | confirmed | `node -e` over the three `admin.json`: the hint has no placeholders and says "off this server" / "fora deste servidor" / "hors de ce serveur"; `sendsNoHost` and `warningNoHost` use `{provider}` only. `npx vitest run src/i18n/messages.parity.test.ts src/i18n/english-fragments.test.ts` → 63 passed |
| 8 | The tab's tests pass, and the new ones fail without the change (crit. 5) | yes | partly | `npx vitest run src/features/admin-settings/scan` → 6 files, 61 passed. M2, M3, M4, M8b and M9 each fail a test. But M6 and M7 (the pt or fr hint put back to the old wording) → all still pass. No test covers a refresh (row 4). `scan-state.test.tsx`, named in PLAN.md, is unchanged |

**Overall:** not met: within one mount the text and the warning follow the form and match the server, but after a refresh of the page's props (a Save, or another action's `revalidatePath`) they can name a host other than the one Save sends.

Findings:

1. Correctness and privacy (row 4): the form's copy of the typed model and endpoint isn't reset when `ProviderFields` remounts from what's stored, so after a Save or a refresh the page can name a host the fields no longer hold, in both directions.
2. Test gap (row 8): nothing pins the pt and fr generic hints, and no test re-renders the form with new props.
3. Outside the spec (owner's call): with a semantic scanner address (156), the files and the provider's key go to that address first; the choice names only the provider, and a changed address shows no warning.

### Re-check after the reset's fix (rows 4 and 8)

Witnessed: 2026-12-08 12:15 EST, by a fresh agent (adversarial re-check). Commit: 537eacad + uncommitted diff (apps/web/AGENTS.md ignored). Machine: macOS 27.2, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | The host the page names is the host the server uses (`scanProvider`) for the same values, including after the page's props are refreshed (a Save, or another root's change) | yes | confirmed | Probe `witness-probe3.test.tsx` mounts the form, edits it or not, re-renders with new props and prints the server's provider, the fields and the page. Another root's endpoint after one was typed: field `b.example.com`, page "openai at b.example.com", server `b.example.com`. A Save that changes nothing stored, endpoint typed: page and field both `typed.example.com`, the warning shows (nothing saved yet). Key replaced: host `a.example.com` on the page and the server. Model only changed by another root: no remount, field and page keep `m1` while the server uses `m2`; the host (`api.openai.com`) is right |
| 8 | The tab's tests pass, and the new ones fail without the change (crit. 5), the pt and fr hints and a refresh included | yes | confirmed | `vitest run src/features/admin-settings/scan` with the working tree's files → all pass. Mutation 1 (the `typedFor !== fieldsKey` reset deleted) → the 3 refresh tests fail. Mutation 2 (`SemanticHint` returns "" with no destination) → the en, pt and fr hint test fails, and 2 others. Mutation 3 (`stored.key` and `saves` dropped from `fieldsKey`) → all pass: no test covers the typed key cleared by a Save, which was so before this change and doesn't move the host |

**Overall:** met: the page and the fields name the same host after a Save or a refresh; the new tests fail without the reset and without the hint.

Observations (none breaks a claim; all from before this change, 136): another root's change of provider doesn't reset the form's chosen provider, and another root's change of model alone doesn't remount the fields, so the page and the fields keep the old ones together until the page is reloaded.
