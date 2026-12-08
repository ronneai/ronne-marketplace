# #293 — The semantic choice says where the files go, as the form stands

> GitHub: [#293](https://github.com/ronneai/ronne-marketplace/issues/293) · Feature:
> [135](../../features/security-ai/135-skill-scanner/SPEC.md), with
> [136](../../features/security-ai/136-scanner-settings-in-web/SPEC.md) · Reported on: 0.6.0, from
> its release notes (the reporter hadn't opened the tab)

## Report

The static scan stays on the server; the semantic scan sends each submission to the LLM provider
root set up. The report asks that the switch itself say the files are sent to the chosen provider,
and that semantic analysis stay off until root turns it on.

Checked against the app (2026-12-08), most of it already holds since 0.6.0:

- **Off until root turns it on.** The analysis defaults to Static (`DEFAULT_SKILL_SCAN_POLICY`), and
  Static and semantic can't be chosen without a provider.
- **With a saved provider**, the choice says "Each submission's files are sent to {provider} at
  {host} ({model})", and choosing it shows "From now on, each scanned submission's files are sent to
  {provider} at {host}. Save to confirm." (135).

**The gap is the provider root picks in the same form (136).** The form reads both texts from the
*saved* provider only (`scanner.provider`). So:

- **No provider saved yet:** root picks one, enters its key and chooses Static and semantic, all
  before one Save. The choice shows the generic hint ("Also asks an LLM whether a skill does what it
  says…"), which doesn't say the files leave the server, and the warning shows nothing (it gets no
  provider). Only the provider section's own hint says where files are sent.
- **A provider saved, another picked:** with semantic saved, root picks another provider or
  endpoint. The choice still names the saved one, and no warning says the files will now go
  elsewhere.

## Goal

Wherever root can turn semantic analysis on, or change where it sends the files, the choice says
where they go as the form stands, and Save is preceded by the warning naming that provider and host.

## Scope

**In:**

- **Where the files go, as the form stands** (`scanDestination`, the tab's own helper): the provider
  from the server's environment, as before; otherwise the provider picked in the form, the model
  typed and the host of the endpoint typed, or the provider's own host when it takes no endpoint or
  none is typed and it doesn't need one. The page gets each provider's own host (`defaultHost`) with
  the list it already has.
- **The choice's text** names that provider and host. A picked provider with no usable endpoint yet
  is named with "at the endpoint entered above" instead of a host.
- **The warning** shows when Static and semantic is chosen and either it isn't what's saved, or the
  provider or the host differs from the saved setup's.
- **The generic hint**, shown when no provider is picked, says the files are sent to the LLM
  provider, off this server.
- All in English, Portuguese and French.

**Out:**

- The provider's name as shown: the same name the tab shows today (`openai`, `ollama`), not the
  menu's label.
- The Static hint ("Item content doesn't leave it"). With a scanner address, files go to the
  operator's scanner service; the address's own hint says so (156).
- The semantic scanner address (156). With one set, the files and the provider's key go to that
  address first, then to the provider; the address's own hint says so, and the warning doesn't
  follow a change of it. Found by the witness; the owner's call whether it needs its own issue.
- Anything the server does: where scans go and what's saved don't change.

## Behaviour

- **Where the files go** (`scanDestination(setup, provider, draft)`):
  - no setup in the form, or the provider set in the environment: the provider in use
    (`scanner.provider`), or none;
  - otherwise none when no provider is picked; else its name, the model typed (trimmed; none when
    empty), and a host:
    - the endpoint typed, where the provider takes one: its host (`new URL(…).host`); none when it
      isn't a URL;
    - no endpoint typed: the provider's own host (`api.openai.com`), or none when it needs an
      endpoint from the web (Azure OpenAI, OpenAI-compatible, Ollama).
- **The saved destination** is the same helper over the setup as stored (its provider, model and
  endpoint), so a form nobody changed gives the same answer twice.
- **The Static and semantic choice** says, as the destination stands: with a host, "sent to
  {provider} at {host} ({model})" or without the model, as today; without a host, "sent to
  {provider}, at the endpoint entered above"; with no destination, the generic hint, which now says
  the files are sent to an LLM provider, off this server.
- **The warning** (`confirmsSemantic`): Static and semantic chosen, a destination, and either the
  saved analysis isn't semantic or there's no saved destination or its provider or host differs.
  The model alone changing doesn't warn: the files go to the same place. Without a host, the warning
  says "at the endpoint entered above".
- The fields report what's typed as it's typed (`ProviderFields`' `onDraft`), so the text and the
  warning follow each keystroke. When the fields start again from what's stored (after a Save, or
  new props after a refresh), the form's copy of what's typed does too, in the same render, so the
  page never names a host the fields don't hold.

## Edge cases

- **The setup can't be used yet** (no key, a key that can't be read): the saved destination comes
  from what's stored, not from the provider in use, so a page nobody changed shows no warning.
  Root still sees the provider in the text, and the existing "scans run static" notice.
- **Semantic saved, the provider removed in the form** ("None"): no destination; the choice shows the
  generic hint, no warning. Scans then run static, as the notice already says after Save.
- **An endpoint typed that isn't a URL:** no host; the server refuses it at Save, as before.
- **Without JavaScript** the page renders from what's saved; nothing new.

## Documentation

- The website's Security scan topic, section Semantic analysis (`security-scan.tsx`, en, pt and fr):
  the last step says the tab also warns when root changes the provider or its endpoint while
  semantic analysis is chosen, labelled `<Since version="0.9.0">`. No topic or section is added or
  renamed; no inline helper changes.

## Acceptance criteria

1. With no provider saved, picking one in the form makes Static and semantic say the files are sent
   to it, at the host of the endpoint typed or its own host, and choosing it shows the warning naming
   them. Without a usable endpoint, both say "at the endpoint entered above".
2. With semantic saved, picking another provider or another endpoint's host shows the warning naming
   the new one; changing only the model doesn't.
3. A form nobody changed shows the same text as before for a saved or environment provider, and no
   warning.
4. The generic hint says the files leave the server, in all three languages; the new messages have
   the same placeholders in each.
5. The tab's tests pass; the new ones fail without the change.
6. The website's Semantic analysis section says the warning also follows a change of provider or
   endpoint, in en, pt and fr, from 0.9.0.

## Decisions

- **Computed in the browser from what's typed**, not asked of the server: the text has to follow the
  form before Save, and the host is the URL's own, the same way the server reads it.
- **Compared by provider and host**, the place the files go; a new model at the same host is the
  same place.
- **The saved destination comes from the stored setup**, not the provider in use, so a setup that
  can't run yet doesn't warn on every visit.

## Open questions

None.
