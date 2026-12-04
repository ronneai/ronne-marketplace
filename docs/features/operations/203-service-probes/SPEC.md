# 203 — Services Ronne reaches

> Milestone: M34 · Depends on: 202, 101, 106, 156, 189 · Design: [MVP §15](../../../MVP/MVP.md#15-decision-log) (System monitoring) · Contracts: none changed

## Goal

Root sees, on the System page, whether each service around Ronne answers and how fast: the database,
the scanner services, the mail server, the OpenTelemetry collector and the company sign-in
providers (owner, 2026-12-02). Containers are the usual way those services run, so this is how
root sees "the containers", without ever giving Ronne the Docker socket, which is root on the host
(156, decision 1).

## Scope

**In:**
- A **Services** panel on Admin › System (202). It has one row per service Ronne is configured to
  use, each with:
  - its state: up, slow or down
  - the latency
  - when it was checked
  - a stable error code
- Probes that only connect and ask for a health answer. They send no credentials, keys or content.

**Out** (and where it goes instead):
- **Docker's container list, their CPU and memory, logs, restarts:** never from Ronne. The
  Documentation shows `docker compose ps` and `docker stats`.
- **Probing an address root types:** never. Targets come only from configuration.
- **History of probe results:** [204](../204-system-history/SPEC.md) samples them.
- **The AI providers of 136 and M24:** their APIs need a key on every call, and a "test" that spends
  tokens isn't a health check. Left out. Their last call's result shows where those features show it.

## Behaviour

### Which services, and how each is probed

A row appears only when the service is configured. Nothing configured, no row.

| Service | When it's listed | Probe | Up when |
|---|---|---|---|
| Database | Always | No new request: the same timed round trip as 202's Database panel | The round trip answers (slow over 500 ms, as the panel warns) |
| Scanner service, static and semantic | `RONNE_SKILL_SCANNER_URL`, `…_SEMANTIC_URL` (156), or root's addresses in Admin › Settings › Security scan | `GET /health` without the scan key, exactly as 156's address check does (same function) | The scan service's own answer, or the proxy refusing for the key |
| Mail (SMTP) | The mail setup's kind is `smtp` (189) | Connect to the host's checked addresses (`checkSmtpHost`), read the greeting, `EHLO`, `QUIT`. No `STARTTLS` handshake beyond what's needed, no `AUTH`, no `MAIL FROM` | A 220 greeting and a 250 to `EHLO` |
| Mail (API providers) | Kind `ses`, `mailgun`, `postmark` or `resend` | No network probe: their APIs need the key. The row shows the outbox instead: queued, failed in the last hour, and the last delivery's result | No failures in the last hour |
| OpenTelemetry collector | 101's endpoint is set and telemetry started | Whether the last export succeeded, read from 101's `failures.ts` state, without a new request | The last export succeeded, or none has been due yet |
| Company sign-in providers | Each enabled OIDC provider (106) | `GET` its discovery document (`/.well-known/openid-configuration`) | 200 with JSON whose `issuer` matches |
| Search engine (205) | An external engine chosen in Admin › Settings › Search or `RONNE_SEARCH_ENGINE` | `GET` the address's root (OpenSearch, Elasticsearch) or `admin/info/system` (Solr), no credentials, after 205's address check | A JSON `version` (or `lucene` for Solr), or a 401 or 403: the cluster answering |

**Timeouts and levels:**
- Each probe has 3 seconds, and they all run at once.
- Slow means over 1 second.
- Down is a timeout, a refused connection, a TLS failure or an unexpected answer.

**Error codes** are stable and translated: `timeout`, `refused`, `dns`, `tls`, `bad_status`,
`unexpected_answer`, `not_allowed`. A response's body or an exception's message is never shown or
stored. The log gets the reason (`system.probe_failed`, 100), with the service's kind, never its
address.

### Safety

- **No SSRF:** the targets are read from configuration only. The action takes no address, and
  nothing on the page lets root edit one. Each address already passed its own checks where it was
  set (156's, 189's `checkSmtpHost`, 106's issuer rules), and the probe runs the same check again
  before connecting. For the mail host that check resolves the name and refuses a private address,
  so a DNS change since then can't turn it inward. The scanner and sign-in addresses are the
  operator's or root's own services, often on an internal network by design, so their checks are
  of shape only (`parseServiceUrl`, `checkIssuer`): `not_allowed` there means the address is no
  longer a valid one. No probe follows a redirect.
- **No credentials:** no scan key, SMTP login, API key or client secret goes on any probe. A test
  records every outgoing request and checks it.
- **Rate:** probes run when the page reads (202's limit, 30 a minute per person) and from 204's
  sampler, at most once a minute per replica, so they never hammer a service.

### Where it lives

- **Probes:** `server/domains/operations/services/probes/`, one file per kind, behind a `Probe`
  interface `{ kind, configured(config), run(signal) }` so 204 can sample them.
- **Display:** the panel goes in `features/admin-system/ServicesPanel.tsx`. Its heading says
  "Services Ronne reaches", with a helper.

## Edge cases

- **A scanner address set both in the environment and by root:** the environment's, as 156 decides.
  Only the address in use is probed.
- **SMTP on port 465 (implicit TLS):** the probe opens TLS first and checks the certificate as
  sending does.
- **An OIDC issuer that's slow on purpose** (rate limits): one probe per minute at most, from the
  sampler. Page reads share its last result if it's less than 30 seconds old.
- **Telemetry off:** no collector row.

## Documentation

- **Running Ronne › Monitoring** (`operations#monitoring`), *The System page*, gets a *Services*
  part. It covers:
  - what each row checks
  - that nothing is sent but a health request
  - that it's what Ronne can reach, not Docker's view, with `docker compose ps` and `docker stats`
    for that
  - what each error code usually means
- **Inline helper** on the panel heading: "Each service Ronne is set up to use, checked from Ronne
  itself. For containers, use `docker compose ps` on the server."

## Acceptance criteria

- [x] Only configured services are listed, each with up, slow or down, its latency and a stable
      code (tests per probe with fake servers: up, slow, refused, timeout, wrong answer).
- [x] No probe carries a key, login, token or secret (a test captures every outgoing request and
      connection).
- [x] No probe takes a target from the request. The checks of 156, 189 and 106 run again before
      connecting (tests: the mail host's name that resolves to a private address is refused with
      `not_allowed` and never connected to; the scanner and sign-in addresses that no longer pass
      their own shape check are refused the same way).
- [x] No response body or exception message reaches the page or the log.
- [x] The API mail providers show the outbox state, with no network call.
- [x] All text is in three languages.
- [x] The Documentation and inline helpers listed above say what the feature does now.

## Open questions

- ~~Should the database be a row?~~ Yes (owner, 2026-12-02): a card from the Database panel's own round trip, with no new request.

**Decision (owner, 2026-12-02):** no "public address" row. If Ronne is down the page isn't reachable anyway, and the proxy in front of it isn't something Ronne can judge from the inside. The cards are the database, the scanners, sign-in providers, the mail server or outbox and the collector.
