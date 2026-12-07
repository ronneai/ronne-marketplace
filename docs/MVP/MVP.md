# Ronne AI Marketplace — MVP

> Status: draft · Source requirements: [`ideas.txt`](./ideas.txt) · Decisions: see [Decision log](#15-decision-log)
>
> Detailed specs live in [`docs/spec/`](../spec/): the [manifest](../spec/manifest.md) and its
> [JSON Schema](../../packages/core/src/schema/ronne.schema.json), and the [CLI files](../spec/cli-files.md).
> Sample items of every type are in [`examples/items/`](../../examples/items/).
> Every dependency follows the [dependency policy](../policies/dependencies.md): licenses, versions and security.

## 1. Vision & goals

Ronne AI Marketplace is an **open-source (MIT), self-hosted, curated registry of AI capabilities** —
skills, agents, rules, hooks, commands and MCP server configurations — that an organisation installs
on its own infrastructure. Humans decide what their AI tools are allowed to do: every capability is
proposed, reviewed, approved and released through an explicit process before anyone can install it.

Items are written once in a canonical format and delivered to the major AI coding platforms
(Claude Code, Codex, Cursor, GitHub Copilot, Antigravity, Gemini CLI, and more later) through the `rmk` CLI and a registry MCP server.

**MVP goals**

- One-command install with a choice of database and interactive root-account creation.
- Role-based accounts (root, moderator, user) managed from the web UI.
- Propose new items or changes to existing ones → review → approve → release with semver + dist-tags.
- Compose items from other items, of any type, with a visual composer.
- Search, install, update and remove items from the terminal (`rmk`) and from inside AI tools (MCP).

**Non-goals for the MVP**

- Public multi-tenant SaaS, billing, or a public item catalogue.
- SSO in the first release. It is planned as a follow-up (§14.3), and the auth library is chosen so it can be added without a rewrite.
- Remote object storage (S3) — local disk only, behind an adapter. S3-compatible storage is planned as M17 (owner, 2026-10-06).
- Federation between Ronne instances and release signing (§14.1, §14.2).
- Notifications (in-app notifications planned as M21 since 2026-10-29: [139](../features/web-ui/139-notification-center/SPEC.md); email and webhooks stay out).

## 2. Personas & roles

Root is a role on the whole instance (`user.role`). **Moderator and user are roles in a
workspace** (owner, 2026-10-05, [091](../features/workspaces/091-workspace-roles/SPEC.md)): someone can
moderate their team's workspace and be a plain user in `global`. Everyone is a member of `global`;
root works in every workspace without being a member. A third role in a workspace, **admin**
(owner, 2026-10-07, [092](../features/workspaces/092-workspace-members/SPEC.md)), runs it: a moderator's
permissions there, plus its members (admins included, not their own membership), its scopes and
its description. **Every user has a personal workspace** (owner, 2026-10-09,
[114](../features/workspaces/114-personal-workspaces/SPEC.md)): private, only theirs, always, and they're
its admin, so anyone can create scopes and items there without asking; what they submit there is
approved without review (§15, Approval). **Workspaces are managed from their own pages** (owner,
2026-10-11, [115](../features/workspaces/115-move-scopes/SPEC.md)): `/workspaces` lists them and
`/workspaces/<name>` shows one to everyone who sees it, with each option only for those allowed.
The Admin area is root's.

| Role | Where | Who | Summary |
|---|---|---|---|
| **root** | instance | The first is created at install time; any root can make others root ([059](../features/identity/059-multiple-roots/SPEC.md)). Instance owners. | Everything a moderator can do, in every workspace, plus user and instance administration and overrides. |
| **admin** | a workspace | Whoever runs it. | A moderator's permissions there, plus its members, scopes and description. |
| **moderator** | a workspace | Trusted reviewers there. | Reviews, approves and releases the workspace's submissions; moves tags, deprecates and yanks its items' versions. |
| **user** | a workspace | Its members. | Proposes new items and changes there, comments on and releases their own. |

**Permission matrix.** *user* and *moderator* mean that role in the item's workspace. Anyone signed
in browses, installs and depends on what's published, member or not; a non-member can't draft,
propose or submit there (`not_a_member`).

| Action | user | moderator | root |
|---|:-:|:-:|:-:|
| Browse catalogue, install items, depend on them (web / CLI / MCP) | ✅ | ✅ | ✅ |
| Create draft & submit new item | ✅ | ✅ | ✅ |
| Propose change to an existing item | ✅ | ✅ | ✅ |
| Comment in a review | own | ✅ | ✅ |
| Request changes in a review | — | ✅ | ✅ |
| Approve or reject a submission (not their own) | — | ✅ | ✅ |
| Publish an approved submission (own or any) | own | ✅ | ✅ |
| Move dist-tags, deprecate a version | — | ✅ | ✅ |
| Yank a version | — | ✅ | ✅ |
| Approve own submission (override, with a reason, audited; [163](../features/review/163-override-reasons/SPEC.md)) | — | — | ✅ |
| In their own personal workspace ([114](../features/workspaces/114-personal-workspaces/SPEC.md)): create its scopes; submit, approved at once without review | ✅ | ✅ | ✅ |
| Ask to join a workspace ([094](../features/workspaces/094-workspace-access-requests/SPEC.md)) | ✅ | ✅ | — |
| Approve or decline requests to join the workspace (094) | — | ✅ | ✅ |
| Manage a workspace's members, create its scopes, edit its description, rename it ([113](../features/workspaces/113-rename-workspaces/SPEC.md)) | — | — | ✅ (and its admins) |
| Move an item to another scope of its workspace ([134](../features/items/134-move-items/SPEC.md)); answer others' requests (never one's own) | ask | ✅ | ✅ (and the workspace's admins) |
| Move a workspace's scopes to another workspace, or ask to ([115](../features/workspaces/115-move-scopes/SPEC.md)); answer moves into it | — | — | ✅ (and its admins; `global`'s and personal workspaces' answered by root) |
| Create and delete workspaces; create scopes anywhere | — | — | ✅ |
| Create / disable users, change roles (root included, not their own) | — | — | ✅ |
| Instance settings (the usage policy, [046](../features/usage/046-usage-telemetry/SPEC.md)) | — | — | ✅ |
| Send feedback to the instance's administrators ([127](../features/feedback/127-send-feedback/SPEC.md)) | ✅ | ✅ | ✅ |
| Read, mark handled and delete that feedback (127) | — | — | ✅ |

Users are **only created from the web app** (by root, or by themselves when root allows it, 190). The CLI never registers accounts.

**Scopes and ownership.** A scope is open to its workspace: any member of the scope's workspace can
propose a new item or a change in it, and review is the gate (091; before workspaces, anyone could
propose in any scope). Root and a workspace's admins (092) create scopes, and so everyone creates
them in their own personal workspace (114). An item's `owner_id` records its original
author and grants no extra rights. The "own" in *Publish* means the author of that approved
submission, so a user whose change proposal to someone else's item is approved may release it.

## 3. Core concepts

### 3.1 Item types

Ronne supports **every kind of customization the major AI platforms use today** (surveyed in
September 2026, see §3.3). Each type has a canonical, platform-neutral definition. Renderers translate
it to each tool, and platforms without an equivalent are skipped with a warning.

| Type | What it is | Canonical source | Platform equivalents |
|---|---|---|---|
| `skill` | A folder of instructions + optional scripts/resources, loaded by the AI on demand | `SKILL.md` folder ([Agent Skills](https://agentskills.io/specification) standard) | Skills (all platforms) |
| `agent` | A sub-agent: prompt, allowed tools, model hint, and the skills/MCP servers/hooks it uses | Markdown + YAML frontmatter | Subagents / custom agents |
| `rule` | Always-on, glob-scoped, model-decided or manual guidance | Markdown + frontmatter `activation: always \| glob \| model \| manual`, `globs:` | CLAUDE.md / `.claude/rules`, AGENTS.md, `.cursor/rules`, Copilot instructions, GEMINI.md, Devin rules, Kiro steering |
| `command` | A reusable prompt / slash command / workflow template, with arguments | Markdown + frontmatter (`args`, `description`) | Slash commands, prompt files, Gemini TOML commands, Devin workflows |
| `hook` | A command run on an AI-tool lifecycle event | `hook.yaml`: canonical event + matcher + command/script | Hooks (Claude, Codex, Cursor, Copilot, Gemini, Devin, Kiro) |
| `mcp-server` | Connection config for an MCP server (stdio command or HTTP URL, args, env var **names** only) | `mcp.yaml` | MCP config files (all platforms) |
| `permission-policy` | Allow / ask / deny rules for tools and shell commands | `policy.yaml`: `{ tool, pattern, decision }` list | Claude `permissions`, Codex `.rules` (Starlark) + approval profiles, Gemini CLI policies and Antigravity `permissions`, both in the home folder only (Copilot has none a repository can commit) |
| `output-style` | A system-prompt style that changes how the agent responds | Markdown | Claude Code only |
| `statusline` | A status-line script / config | Script + `statusline.yaml` | Claude Code, Copilot CLI, Antigravity CLI |
| `lsp-server` | A language-server config that gives the agent code intelligence | `lsp.yaml` | Claude Code (via plugin), Copilot CLI |
| `bundle` | A named set of items installed together; the unit the visual composer edits (§8) | `ronne.yaml` with `dependencies` only | Plugins / extensions / powers (see *native plugin feeds* in §3.3) |

Every item name is **scoped**, such as `@team/code-review`, and unique within the instance. Scopes
and names are lowercase `a-z`, `0-9` and `-`. An item's type is fixed when it is first created; a
different type means a new item.

**Which types can depend on which.** Any type on any type ([096](../features/items/096-any-dependency/SPEC.md),
owner 2026-10-05): a skill on the agent it works with, a rule on an MCP server, an agent on another
agent, so people compose what works for them. A bundle lists at least one dependency; an item can't
depend on itself. Items may need each other (a cycle, allowed since [112](../features/items/112-dependency-cycles/SPEC.md), owner 2026-10-08): they're
submitted, released and installed together (§4.1, §4.3). Until 096, only bundles
(any type), agents (skills, MCP servers, hooks, rules, commands), and skills and commands (MCP
servers) could have dependencies.

**Canonical hook events.** Hooks are the least standardised type. Ronne uses a neutral event vocabulary:

| Canonical event | Meaning |
|---|---|
| `session.start` | A session begins |
| `session.end` | A session ends |
| `prompt.submit` | The user sends a prompt |
| `tool.before` / `tool.after` | Around any tool call; matcher filters by tool (`shell`, `edit`, `read`, `mcp:<server>`…) |
| `permission.request` | The agent asks for permission |
| `subagent.start` / `subagent.stop` | Around a sub-agent run |
| `compact.before` | Before context is compacted |
| `agent.stop` | The agent finishes responding |

It maps them to each platform's names, for example `tool.before` → `PreToolUse` (Claude, Codex),
`preToolUse` (Copilot), `preToolUse` / `beforeShellExecution` (Cursor), `BeforeTool` (Gemini CLI), `PreToolUse` (Antigravity), `pre_run_command` (Devin).
An event with no equivalent on a target makes the renderer warn and skip that hook.
**Hooks, permission policies and MCP servers are flagged as high-risk in review** (§12).

### 3.2 Canonical manifest — `ronne.yaml`

Each item version is a directory with a `ronne.yaml` manifest plus its files. The manifest is the
single source of truth; platform-specific files are **generated** from it at install time.

An item's full name is `@scope/name` in the `global` workspace and `@workspace/scope/name` in any
other ([118](../features/workspaces/118-workspace-in-names/SPEC.md)): scope names are unique per workspace.
Two segments always mean `global`.

```yaml
name: "@platform/code-reviewer"
type: agent
version: 1.4.0            # set by the release process, not by the author
description: Reviews diffs for correctness and security issues.
license: MIT
keywords: [review, security]

files:
  - prompt.md             # agent system prompt

agent:
  prompt: prompt.md
  tools: [read, grep, bash]
  model: default

dependencies:             # what the visual composer edits
  "@platform/secure-coding": "^2.0.0"     # skill
  "@platform/github-mcp": "~1.1.0"        # mcp-server
  "@platform/lint-on-edit": "^1.0.0"      # hook

targets:                  # optional per-platform overrides / opt-outs
  claude-code: {}
  codex: {}
  cursor:
    enabled: false        # this agent is not offered for Cursor
```

The manifest is validated by a shared JSON Schema in `packages/core` (used by the web app, CLI and
MCP server). The full field reference for every type is in [`docs/spec/manifest.md`](../spec/manifest.md).

### 3.3 Platform renderers

#### Goal: any platform — is that complex?

**Not in the core. The ongoing cost is maintenance.** Everything that matters is platform-neutral:
the manifest, versioning, review, dependency resolution and the lockfile. A platform is a
**renderer module** implementing one interface:

```ts
interface PlatformRenderer {
  id: string;                                      // "claude-code", "codex", …
  detect(probe: ProjectProbe): Promise<boolean>;   // auto-pick the target
  supports(type: ItemType): SupportLevel;          // "native" | "degraded" | "none"
  render(item: RenderInput, context: { scope: "project" | "user" }): RenderResult;
}
// Removing needs no method: .rmk/state.json records every change rmk made (spec 021).
```

Adding a platform means writing one module plus fixture tests (golden files). That is days, not weeks,
and it can be contributed by the community. Two things make it manageable:

1. **Standards are converging.**
   - Agent Skills (`SKILL.md`) is read by every surveyed tool, and many read the neutral `.agents/skills/` path.
   - `AGENTS.md` is read by Codex, Cursor, Copilot, Devin and Antigravity.
   - MCP is universal.
   - Renderers prefer these shared formats, so one rendered file often serves several tools.
2. **Degrade, don't fail.** When a platform has no equivalent (for example output styles outside Claude Code), `rmk` warns and continues. The item page shows a support matrix, so users know before installing.

The real costs:
- Platforms change paths often. Windsurf became Devin Desktop, and Gemini CLI moved to Antigravity CLI, in 2026 alone.
- Hook semantics differ between tools.

Mitigations: renderers are versioned, each has golden-file tests, and each platform has a named maintainer.

#### Platform tiers

| Tier | Platforms | When |
|---|---|---|
| 1 | Claude Code, Codex CLI, Cursor | MVP (M4–M5) |
| 2 | GitHub Copilot (VS Code + CLI), Antigravity CLI and Gemini CLI, Devin (Desktop and CLI; ex-Windsurf) | Right after the MVP |
| 3 | Kiro, Cline / Roo, JetBrains Junie, … | Community renderers |

#### Mapping (project scope; user scope uses the home-directory equivalents)

Surveyed September 2026; the Claude Code, Codex and Cursor columns were re-checked on 2026-09-28 for 023, 024 and 025, the Devin column on 2026-09-28 for the 030 spec, the Copilot column on 2026-11-22 for 028, and the Gemini CLI and Antigravity CLI columns on 2026-11-22 for 029. Paths are re-verified when each renderer is built.

| Type | Claude Code | Codex CLI | Cursor | Copilot | Gemini CLI | Antigravity CLI | Devin |
|---|---|---|---|---|---|---|---|
| skill | `.claude/skills/<n>/` | `.agents/skills/<n>/` (user: `~/.agents/skills/`) | `.agents/skills/<n>/` (also reads `.cursor/skills/`, `.claude/skills/`, `.codex/skills/`) | `.github/skills/<n>/` (the only folder VS Code's Copilot harness reads; the CLI also reads `.agents/skills/`, `.claude/skills/`) | `.agents/skills/<n>/` (also `.gemini/skills/`; user: `~/.agents/skills/`) | `.agents/skills/<n>/` (user: `~/.gemini/config/skills/`) | `.agents/skills/<n>/` (also reads `.claude/`, `.github/`, `.windsurf/skills/`) |
| agent | `.claude/agents/<n>.md` | `.codex/agents/<n>.toml` (`name`, `description`, `developer_instructions`) | `.cursor/agents/<n>.md` (no tools field; `readonly`; also reads `.claude/agents/`) | `.github/agents/<n>.agent.md` (also reads `.claude/agents/`) | `.gemini/agents/<n>.md` | `.agents/agents/<n>.md` (own tool names; user: `~/.gemini/config/agents/`) | `.devin/agents/<n>.md` (preview; also reads `.claude/`) |
| rule | `.claude/rules/<n>.md` | section in `AGENTS.md` (one file per folder, 32 KiB cap) | `.cursor/rules/<n>.mdc` (user rules are a setting, not a file) | `always`: a section of `.github/copilot-instructions.md`; `glob`: `.github/instructions/<n>.instructions.md` (`applyTo`) | section in `GEMINI.md` | `.agents/rules/<n>.md` (`trigger`, `globs`; `manual` rules as skills, since the CLI has no rule mentions) | `.devin/rules/<n>.md` (`trigger`) |
| command | rendered as a skill, `.claude/skills/<n>/` (`.claude/commands/` is legacy) | rendered as a skill (custom prompts are deprecated) | rendered as a skill with `disable-model-invocation: true` | rendered as a skill in `.github/skills/` (prompt files are VS Code's deprecated Local harness only) | `.gemini/commands/<n>.toml` | rendered as a skill (every skill is a command) | rendered as a skill (workflows dropped with Cascade) |
| hook | `hooks` in `.claude/settings.json` | `.codex/hooks.json` (same events as Claude Code; trusted in `/hooks` first) | `.cursor/hooks.json` (`version: 1`, its own event names; also runs Claude Code's hooks) | `.github/hooks/<n>.json` (CLI format, one file per item; the CLI's tool names as matchers, `<server>-<tool>` for MCP tools; the CLI and VS Code's Copilot harness also run Claude Code's hooks) | `hooks` in `.gemini/settings.json` (`BeforeTool`…, ms) | `<n>` in `.agents/hooks.json` (`PreToolUse`…, seconds; no project-folder variable) | `.devin/hooks.v1.json` (Claude Code format) |
| mcp-server | `.mcp.json` | `[mcp_servers.<n>]` in `.codex/config.toml` (secrets by env var name: `env_vars`, `bearer_token_env_var`) | `.cursor/mcp.json` (`${env:NAME}`) | `.mcp.json`, shared with Claude Code (the CLI and VS Code's Copilot harness; user: `~/.copilot/mcp-config.json`) | `mcpServers` in `.gemini/settings.json` (`${NAME}`, `httpUrl`) | `.agents/mcp_config.json` (`serverUrl`; no env reference syntax documented, so secrets are left out) | `.devin/mcp_config.json` |
| permission-policy | `permissions` in `.claude/settings.json` | `.codex/rules/<n>.rules` (Starlark, `allow`/`prompt`/`forbidden`; experimental) | `permissions` in `.cursor/cli.json` (the CLI only; `Shell(cmd:args)`, no ask) | none (nothing a repo can commit) | user only: `~/.gemini/policies/<n>.toml` (project policies non-functional) | user only: `permissions` in `~/.gemini/antigravity-cli/settings.json` | `permissions` in `.devin/config.json` |
| output-style | `.claude/output-styles/<n>.md` | none | none | none | none | none | none |
| statusline | `statusLine` in settings | none (`tui.status_line` takes built-in ids only) | none (the CLI has one, undocumented) | user only: `statusLine` in `~/.copilot/settings.json` | none | user only: `statusLine` in `~/.gemini/antigravity-cli/settings.json` | none |
| lsp-server | `.lsp.json` in a generated local plugin (plugins only) | none | built-in, not needed | `.github/lsp.json` (CLI) | none | none | none |
| bundle | installs members (or native plugin feeds) | same | same | same | same | same | same |

Notes:
- Claude Code reads `AGENTS.md` only when the project has no `CLAUDE.md` (checked 2026-09-28), so rules for Claude go to `.claude/rules/`, which it always reads ([023](../features/renderers/023-claude-code-renderer/SPEC.md)).
- The Codex and Cursor columns were re-checked on 2026-09-28 for [024](../features/renderers/024-codex-renderer/SPEC.md) and [025](../features/renderers/025-cursor-renderer/SPEC.md): both moved commands into skills, and Cursor also reads `.claude/skills/`, `.claude/agents/` and Claude Code's hooks for compatibility, which matters when both are targets. With both targets, Cursor leaves skills, commands and hooks to Claude Code's copy (re-checked 2026-09-29 for 025).
- When one project targets several tools, the renderer writes each shared format once. For example, a single `.agents/skills/<n>/` serves Codex, Cursor, Gemini CLI, Antigravity and Devin.
- Agents and skills named in frontmatter ([097](../features/items/097-frontmatter-references/SPEC.md), checked 2026-10-05): a skill's `agent: @scope/name` is written for Claude Code as the installed agent's name with `context: fork`, and an agent's skill dependencies as `skills:` (preloaded; not skills with `disable-model-invocation`), both `plugin:name` inside a plugin. Codex and Cursor read neither, and the Agent Skills standard refuses unknown keys, so the `.agents/skills/` copy goes without `agent` and `context`, with a warning.

#### Native plugin feeds (M11)

Several platforms have their own plugin marketplaces:
- Claude Code: `.claude-plugin/marketplace.json`
- Codex: `.agents/plugins/marketplace.json`
- Cursor: `.cursor-plugin/marketplace.json` (Cursor and Copilot also read [Agent Plugins 1.0](https://agent-plugins.org/) plugins)
- Copilot: `.github/plugin/marketplace.json`, with Agent Plugins 1.0 plugins and Copilot's `com.github.copilot/` extensions ([028](../features/renderers/028-copilot-renderer/SPEC.md))
- Gemini CLI: extensions (`gemini-extension.json`), and Antigravity: plugins (`plugin.json`), both in the git mirror without a marketplace file, since neither tool can add one a third party serves ([029](../features/renderers/029-gemini-antigravity-renderers/SPEC.md))

A Ronne instance **publishes its released items as a native marketplace feed** for each of these,
so people can install from inside the tool without `rmk`, while Ronne stays the source of truth and
the approval gate (owner, 2026-10-03; M11, contract in [plugin feeds](../spec/plugin-feeds.md)):
- Every installable item is a plugin, with its dependencies; a bundle is a plugin with its members.
  Plugins are built from the renderers' output, so the mappings above stay the single source.
- **Claude Code** adds the instance directly: an HTTPS `marketplace.json` with `archive` (zip)
  entries, read with a personal access token through `headersHelper` ([077](../features/plugin-feeds/077-claude-code-marketplace/SPEC.md)).
- **Codex, Cursor and Copilot** only add git repositories (Cursor: a team admin imports it), so `rmk feed
  build` writes the feed as a repository tree that a scheduled CI job keeps current ([078](../features/plugin-feeds/078-plugin-feed-mirror/SPEC.md), [028](../features/renderers/028-copilot-renderer/SPEC.md)).
  The instance can also push that tree itself, on every catalogue change, to a git repository root
  links in Admin › Settings with an encrypted token ([152](../features/export-import/152-git-repositories/SPEC.md), [153](../features/plugin-feeds/153-git-push-feeds/SPEC.md), planned);
  `rmk feed build` stays for a mirror built outside the instance.
- **Antigravity and Gemini CLI** have no marketplace a third party can serve, so the same mirror
  carries their plugins and extensions as folders, installed from a clone ([029](../features/renderers/029-gemini-antigravity-renderers/SPEC.md)).

(This was called "native plugin export" until 2026-09-30; "export" now means sending a local item
to the registry as a draft, §4.1 and §6.)

Rules for renderers:

- **Where comments are allowed** (Markdown, TOML, YAML, scripts), generated files carry a marker such
  as `<!-- managed by rmk: @scope/name@1.4.0 -->`. Shared Markdown files like `AGENTS.md` get a fenced
  section between `<!-- rmk:begin @scope/name -->` and `<!-- rmk:end @scope/name -->`.
- **JSON has no comments**, so `settings.json`, `.mcp.json`, `hooks.json` and similar files are
  edited key by key. The source of truth for what rmk owns is the local state file
  `.rmk/state.json` (see [CLI files](../spec/cli-files.md)). It lists every file and every JSON or
  TOML key path rmk wrote, with a hash of what it wrote.
- **Never overwrite unmanaged content.** Before an update or removal, rmk compares the file or key
  with the hash in the state file. If a user has edited it, rmk stops, reports the conflict, and
  leaves it alone unless `--force` is given.
- If an item type isn't supported on a target, `rmk` warns and skips it. It doesn't fail the whole install.

### 3.4 Versions and dist-tags

- Versions follow **semver** and are **immutable** once published.
- **Dist-tags** are movable pointers, as in npm: `latest` (default, set on every stable release),
  plus optional tags like `next` or `beta`. Installing without a version resolves `latest`.
- **Pre-releases** are real semver pre-releases, such as `1.1.0-beta.1`. They are published under a
  tag other than `latest` (`next` by default) and never become `latest`. Ranges like `^1.0.0` don't
  match pre-releases, following npm's rules.
- **Deprecate**: the version stays installable but shows a warning.
  **Yank**: new installs can't resolve it, but existing lockfiles still can.

## 4. Workflows

### 4.1 Submission lifecycle (new item or change proposal)

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> submitted: author submits
    submitted --> changes_requested: reviewer requests changes
    changes_requested --> submitted: author resubmits
    submitted --> approved: 1 moderator/root (not author)
    submitted --> rejected: reviewer rejects
    draft --> withdrawn: author withdraws
    submitted --> withdrawn
    changes_requested --> withdrawn
    approved --> withdrawn
    approved --> published: author or moderator releases
    rejected --> [*]
    withdrawn --> draft: author restores
    withdrawn --> [*]
    published --> [*]
```

- **Drafts** are private to the author. They can be edited in the form editor, the file editor or the visual composer.
- **A draft can also arrive from the author's AI tool** (M7, owner 2026-09-30): `rmk export`, or the registry MCP server's export tools, read an item the person wrote in the tool's own files (a skill folder, an agent, a command, a rule, an MCP server), show what would be uploaded, and create the draft with the person's token ([037](../features/cli-api/037-draft-upload-api/SPEC.md)–[041](../features/export-import/041-export-dependencies/SPEC.md), [native readers spec](../spec/native-readers.md)). The person picks the scope. Nothing is submitted from there: reviewing the draft and submitting it stay in the web app.
- **Withdrawing** is allowed until release: from `draft`, `submitted`, `changes_requested` (owner decision, 2026-09-27) or `approved` (owner, 2026-10-02). It asks whether to **archive** (`withdrawn`, shown as "archived": private to the author, restorable as a draft) or **delete for good**, which only a submission nobody has reviewed allows (owner, 2026-10-02, [057](../features/items/057-withdraw-archive-delete/SPEC.md)). An approved one can therefore only be archived.
- **Approval** needs one moderator or root other than the author. Root can self-approve as an audited override, which always gives a reason ([163](../features/review/163-override-reasons/SPEC.md)); an ordinary approval's message is optional.
- **Approval freezes the content**, so any later edit sends the submission back to `submitted`.
- **Submitted and released together** (owner, 2026-10-08, [112](../features/items/112-dependency-cycles/SPEC.md)). An item goes through review
  with what it needs, all or none:
  - **Submit** on an item submits it with every one of the author's own drafts it depends on,
    directly or through others, cycles included, in one transaction. Dependencies already in review,
    approved or released aren't part of it.
  - **Release** on an approved item releases it with every dependency, direct or through others,
    that has no released version matching its range yet. They must all be approved; the versions
    are recorded in one transaction, so a failure leaves nothing half released.
  - Bulk submit and bulk release work in the same groups; two groups sharing an item are one.
  - Another author's item is never submitted or released by someone else: it counts as a
    dependency once it's published (089).
  - Each member is still reviewed and approved on its own.
- **Change proposals** work the same way, but target an existing item. The reviewer sees a diff against the version it was based on (usually `latest`). If a newer version was published in the meantime, the submission is marked **stale** and must be rebased before it can be approved.

### 4.2 Release

```mermaid
flowchart LR
    A[approved submission] --> B{bump}
    B -->|patch / minor / major| C[compute version]
    C --> D[pack .tgz + sha256]
    D --> E[store artifact]
    E --> F[insert item_version]
    F --> G[move dist-tag<br/>latest by default]
    G --> H[audit log]
```

- The publisher chooses the bump (the default is suggested from the diff) and the dist-tag.
- A first stable release is `1.0.0`. A first pre-release is `1.0.0-<id>.1`, such as `1.0.0-beta.1`.
  Later pre-releases increase the number, and releasing the stable version drops the suffix.
- An item released with its dependencies (§4.1, [112](../features/items/112-dependency-cycles/SPEC.md)) is one group: every artifact is packed
  and stored first, then all the versions are recorded in one transaction.
- Artifacts are stored as `storage/<scope>/<name>/<version>.tgz` behind a `StorageAdapter` interface. Local disk is used for the MVP. Artifacts never change: when a failed release left other bytes at that path (no version points to them), the new ones go to `<version>-<first 12 of their sha256>.tgz`, and the version records its path ([112](../features/items/112-dependency-cycles/SPEC.md)).

### 4.3 Install / update

1. `rmk install @platform/code-reviewer --target claude-code` resolves the dist-tag or range and the dependency tree.
2. It downloads the tarballs and verifies each sha256.
3. It renders the files for the target and writes `rmk.lock`, which records the resolved versions and checksums.
4. `rmk update` re-resolves within the ranges and re-renders. `rmk remove` deletes only the files marked as managed by rmk.

**Resolver rules** (implemented once in `packages/core`, used by the CLI, the MCP server and `POST /resolve`):

- **One version of each item per install scope.** Rendered files are named after the item (for
  example `.claude/skills/<name>/`), so two versions can't sit side by side. The resolver picks the
  highest version that satisfies every range that asks for the item and works with the others
  (below); a version the lockfile pins comes first while it still fits.
- **Older versions when the newest conflict** (owner, 2026-10-08, [#141](../issues/141-resolver-backtracking/SPEC.md)).
  When the newest versions in range ask for ranges that can't all be met, the resolver sets aside
  a version whose dependencies asked for a losing range and tries the next older one, item by item
  in name order, so a later release of a dependency doesn't break an item that installed before.
  A request that resolved without this resolves to the same versions. A dependency on an item or
  tag that doesn't exist never starts this search. Before the search, every item the first try
  asked for is read, so a missing one is reported rather than stepped around; one that only a
  version tried along the way asks for ends that path, and older versions past it aren't tried.
  The search is bounded, and at the bound the first conflict is reported. A first try that keeps
  changing versions without settling isn't searched: it fails as before.
- **Conflicts fail the install** when no choice of versions within the ranges works. The resolver
  stops and names the items that asked for each range, as the newest versions asked for them.
  Nothing is written.
- **Cycles are allowed** (owner, 2026-10-08, [112](../features/items/112-dependency-cycles/SPEC.md)). Items that need each other resolve to one
  version each and are installed together. An item can't depend on itself.
- **Only what the requests reach is installed.** An item that nothing asks for any more, directly
  or through others, leaves the resolution, even when it and another still ask for each other.
- **Yanked versions** are skipped when resolving a range, but a version pinned in `rmk.lock` is
  still downloaded.
- **Deprecated versions** resolve normally and print their message.

**Lockfile location.** A project install writes `rmk.lock` at the project root, next to
`rmk.config.json`. A user-scope install (`--scope user`) writes `~/.config/rmk/user.lock`. Formats
are in [CLI files](../spec/cli-files.md).

**Secrets.** rmk never stores secret values. An `mcp-server` item lists the env var names it needs,
and the renderer writes references such as `${GITHUB_TOKEN}` in each platform's own syntax. After
an install, rmk lists the variables that aren't set in the current environment and tells the user
how to set them. Planned in [146](../features/cli-api/146-mcp-server-setup/SPEC.md) (2026-10-29): an item's own
set-up notes, `rmk mcp check` at any time, and "Set up on your machine" on the item page.

## 5. Installation / bootstrap

Two supported paths:

- **Node:** `npx @ronneai/marketplace` (or `npm install --global @ronneai/marketplace`, then
  `rmk-server`), with no clone, no Docker and no build, on `http://localhost:7650`; data in a folder
  per system ([082](../features/install/082-server-npm-package/SPEC.md)). From a clone or fork, for
  developers: `pnpm build && pnpm start` and open the address
- **Docker:** with only `compose.yaml`, `docker compose up -d` (pulls `ronneai/marketplace` from
  Docker Hub) and open `http://localhost:7650` (details in [feature 005](../features/install/005-docker/SPEC.md) and,
  for the published image, [035](../features/install/035-docker-hub-image/SPEC.md)). A Caddy proxy in
  `compose.yaml` is the only way in: HTTP on host port 7650 and HTTPS on 7651, or 80 and 443 with
  `RONNE_DOMAIN` and an automatic certificate, own certificate files or Caddy's internal CA
  ([080](../features/install/080-docker-https/SPEC.md))

Either way, the first visit opens the setup in the browser ([036](../features/install/036-web-setup/SPEC.md)):
until the instance is set up, every page redirects to `/setup` and the API answers `503
setup_required`. The same setup runs in the terminal as `pnpm run setup` (in Docker,
`docker compose exec web pnpm run setup`), for scripts and for anyone who prefers it. The web
setup asks for a one-time **setup code** that only the operator sees: the server makes it when it
starts and isn't set up, keeps it in the data folder and prints it in its log at every such start,
and the install script prints it (and, on this computer, opens `/setup#code=…`). So an instance reachable before it's set up can't be claimed by its
first visitor; the terminal setup doesn't ask, since shell access is the proof
([161](../features/install/161-setup-code/SPEC.md)). Neither needs a restart: the app reads its settings on
each request.

Supported databases: SQLite (default), MySQL 8.4+, MariaDB 10.11+ and PostgreSQL 15+. Every pull
request runs the database tests on the minimum versions, and a weekly run tests the latest ones
([feature 004](../features/platform/004-ci-db-matrix/SPEC.md)).

Supported runtimes: the target is the newest Node.js Active LTS (26 since 2026-11-20, [188](../features/platform/188-node-26-target/SPEC.md);
24 before), used for development, CI, the Docker image and the bundles. The minimum for
self-hosting and `rmk` is the oldest LTS still receiving security fixes (22, until April 2027),
from 22.14.0 ([#315](../issues/315-node-22-14-minimum/SPEC.md)). CI runs everything on the target and `pnpm test:runtime` on the minimum, and nothing
on the versions between ([test-runs.md](../knowledge/test-runs.md#which-nodejs-version-runs-what)). The Docker image is built for `linux/amd64`
and `linux/arm64`. See the [dependency policy](../policies/dependencies.md#2-versions).

npm packages: `@ronneai/marketplace` (installer), `@ronneai/rmk` (the CLI; its binary is `rmk`,
because the unscoped `rmk` package name is taken), `@ronneai/mcp` and `@ronneai/core`. The
`@ronneai` scope is ours on npmjs.com and matches the GitHub organisation; `@ronne` isn't ours.
They're published to npmjs.com, not GitHub Packages: see the decision log (§15).

The setup, in the browser or as the `setup` script:

1. **Pick a database:** SQLite (default, stored in `./data/ronne.db`), MySQL/MariaDB, or PostgreSQL.
2. **Enter server details** (not asked for SQLite): host, port, database name, user and password. Ronne does **not** install the database server.
3. **Validate the connection**, then check permissions by creating and dropping a probe table. On failure, show the error and ask again.
4. **Write `.env`**: `DATABASE_URL`, a generated `AUTH_SECRET`, `STORAGE_PATH`, `PUBLIC_URL`.
5. **Run migrations** with Kysely's migrator.
6. **Create the root account**: email, password (entered twice), and display name.
7. Send the person to sign in (the browser), or print the URL and the next steps (the script).

The setup refuses to create a root account if one already exists; more roots are added from the admin area ([059](../features/identity/059-multiple-roots/SPEC.md)). A separate `pnpm run reset-root-password` command handles recovery (`--email` picks the root when there are several).

`pnpm setup` (without `run`) is a pnpm built-in that configures pnpm itself, so the command is always
written `pnpm run setup`. Full behaviour, including a non-interactive mode for Docker and CI, is in
[feature 003](../features/install/003-setup-installer/SPEC.md).

## 6. CLI — `rmk`

> The names `ronne` and `ronneai` are reserved for another product.

| Command | Description |
|---|---|
| `rmk login [--registry <url>]` | Prompts for email and password, exchanges them for a **personal access token**, and stores it in `~/.config/rmk/config.json` (mode 0600). A registry named with `--registry` becomes the default. |
| `rmk login --token <token>` | Uses a personal access token created in the web app (**Access tokens**), for example in CI or where typing a password isn't wanted. |
| `rmk logout` / `rmk whoami` | Revoke the token locally and on the server / show the current user and registry, and where the registry came from. |
| `rmk plugin-setup claude-code [--scope user\|project] [--remove] [--static-headers]` | Add the registry's plugin marketplace to Claude Code's settings (`extraKnownMarketplaces`, with `rmk auth headers` as its `headersHelper`), through the applier, so it's never overwritten and `--remove` takes it out ([077](../features/plugin-feeds/077-claude-code-marketplace/SPEC.md)). |
| `rmk auth headers [--registry <url>]` | Print `{"Authorization":"Bearer <token>"}` for the registry's saved token (or `RMK_TOKEN`) and nothing else: Claude Code's `headersHelper` for the plugin marketplace ([077](../features/plugin-feeds/077-claude-code-marketplace/SPEC.md)). Exits 1 without a token. |
| `rmk feed build --out <dir> [--tools claude-code,codex,cursor,copilot,antigravity,gemini] [--force]` | Write the registry's plugin feeds as a git repository tree that Codex, Cursor, Copilot and Claude Code add as a marketplace, with Antigravity's plugins and Gemini CLI's extensions as folders: the plugins, each tool's marketplace file and `.rmk-feed.json`. Touches only what it wrote, and a second run with nothing new changes nothing ([078](../features/plugin-feeds/078-plugin-feed-mirror/SPEC.md)). |
| `rmk search <query> [--workspace <name>]` · `rmk list [--installed]` | Browse the catalogue, or one workspace's items ([095](../features/cli-api/095-workspaces-cli-api/SPEC.md)), best match first since M22; a result found in a file says where (`matched in SKILL.md: …`, [144](../features/catalogue/144-search-file-contents/SPEC.md)) / show installed items. |
| `rmk info <item>[@version]` | Show metadata, the item's workspace (and whether it's private), versions, dist-tags and dependencies. |
| `rmk workspaces` | The workspaces you see, with your role in each, and the address to ask to join where you aren't a member (M13, 095). Asking is done in the web app. |
| `rmk install <item>[@tag\|range]... [--target <platform>[,<platform>]\|all] [--scope project\|user]` | Install items. The default target comes from `rmk.config.json`, or is detected from the project. `rmk platforms` lists the available renderers and which item types each supports. |
| `rmk update [item]` · `rmk outdated` | Update within ranges / list available updates. |
| `rmk remove <item>` | Remove the item and its managed files. Dependencies are removed too if nothing else needs them. |
| `rmk export [<path\|name>...] [--to <@scope>]` | Send items you wrote in your AI tool's folders to the registry as **drafts** (M7, [038](../features/export-import/038-rmk-export/SPEC.md)): shows what would be uploaded, asks, uploads, and prints each draft's address. It never submits, and refuses items `rmk` installed. The scope prompt lists only scopes in your workspaces, grouped by workspace (095). |
| `rmk telemetry [on\|off\|status\|preview\|flush]` | Usage reporting under each registry's policy ([046](../features/usage/046-usage-telemetry/SPEC.md)): `status` shows the policy and whether rmk reports; `off` and `on` are the person's choice where the policy lets them choose; `preview` prints what would be sent. `rmk telemetry hook <tool>` is what the AI tools' usage hooks run. |
| `rmk newsletter [subscribe\|unsubscribe] [<email>]` | Subscribe to Ronne AI's newsletter on www.ronne.ai, or ask to leave it ([212](../features/cli-api/212-rmk-newsletter/SPEC.md)): asks what it wasn't given, then ronne.ai sends an email to confirm either way. The only command that reaches ronne.ai, and only when it runs. |

- There is no `register` command.
- Every command except `login` needs a valid token. Tokens can be revoked from the web UI.
- `rmk.lock` is meant to be committed so that a team gets reproducible installs.
- Output is human-readable by default, with `--json` for scripts and agents.

## 7. Registry MCP server

`packages/mcp` exposes the registry to AI tools, so users can manage items without leaving their AI tool.

- **Read tools:** `search_items` (by workspace too, each result naming its workspace and, since M22, where it matched, a file's path and snippet included: [144](../features/catalogue/144-search-file-contents/SPEC.md)), `list_workspaces` (the workspaces you see, your role, and where to ask to join: [095](../features/cli-api/095-workspaces-cli-api/SPEC.md)), `get_item`, `list_installed`, `check_outdated`.
- **Plan tools:** `plan_install`, `plan_update`, `plan_remove`. They write nothing. Each returns a
  `planId` and a readable list of the files and keys it would change, plus any warnings (skipped
  types, missing env vars, risk flags).
- **Apply tool:** `apply_plan(planId)`. It writes the planned changes.
- **Export tools** (M7, [039](../features/export-import/039-mcp-export-tools/SPEC.md)): `list_local_items` and
  `plan_export` read and upload nothing; `export_items(planId)` creates the drafts of that plan in
  the registry. `plan_export` gives no `planId` until the person has chosen the scope (and, with
  [041](../features/export-import/041-export-dependencies/SPEC.md), what to do with the item's dependencies), so
  the assistant has to ask.
- It runs locally over stdio and reuses the `rmk` token and config, plus the same resolver and renderers from `packages/core`.
- **Why two steps:** an AI tool asks the user for permission *before* a tool call runs, not after.
  Splitting plan and apply means the user sees the plan in the conversation, and then approves the
  `apply_plan` call. Plans expire after 10 minutes, and applying fails if the lockfile or any
  target file changed since the plan was made. Exports follow the same rule: the plan names every
  file that would leave the machine, and `export_items` is the call the person approves.
- `rmk mcp-setup --target <platform>` registers the MCP server with each platform.

## 8. Web application

| Area | Pages / features |
|---|---|
| Auth | Sign in (email and password only), sign out, change password, manage personal access tokens. "Forgot password" explains that a root admin resets it, or, once 194 is built and root turns it on, resets it by email: a 6-digit code, then the account's two-factor, then a new password, never a sign-in and never for a root account; outgoing email (189) sends security notices when the way someone signs in changes |
| Home | Search box; recently published and most used items (by download count); the viewer's submissions in progress and, for moderators and root, the review count ([018](../features/catalogue/018-catalogue/SPEC.md)). A page of its own, which later sections join |
| Catalogue | Search and filter by type and keyword; item page with README, versions, dist-tags, dependencies and install snippet |
| Authoring | Submission editor: manifest form + file editor (CodeMirror 6) + `.zip` import + **visual composer** |
| Review | Queue of `submitted` items; diff view; comments; approve / request changes / reject; risk flags (§12) |
| Release | Publish dialog (bump, dist-tag, notes); move tags; deprecate / yank |
| Workspaces | The workspaces the viewer sees, each with its page: scopes, members, requests to join, scope moves and item moves ([134](../features/items/134-move-items/SPEC.md)), each shown to those allowed; root's list has every workspace, New workspace and the Kind filter ([115](../features/workspaces/115-move-scopes/SPEC.md)); the sidebar's switcher sets the current workspace that the Catalogue, Reviews and My submissions show ([120](../features/workspaces/120-workspace-filter/SPEC.md)) |
| Admin (root) | Users (create, disable, reset password, change role); instance settings; audit log |

**Visual composer** ([031](../features/items/031-visual-composer/SPEC.md)). Built with React Flow. It
shows a canvas where the draft's node connects to the items it depends on, picked from the catalogue,
each with a version-range selector; every type has it since [096](../features/items/096-any-dependency/SPEC.md). The canvas is a **view over
`dependencies` in `ronne.yaml`**: saving writes the manifest, so reviews always see a plain text
diff. Canvas positions are stored in `.ronne/layout.json` in the draft. The packer leaves `.ronne/`
out, so they are never released, and review diffs only say that they changed.

## 9. Architecture

### 9.1 Monorepo (pnpm + Turborepo)

```
ronne-marketplace/
├─ apps/
│  └─ web/                 # Next.js (App Router): UI + server actions + /api/v1
├─ packages/
│  ├─ core/                # manifest schema, semver resolver, packer, platform renderers, API client
│  ├─ cli/                 # `rmk` (commander/citty), depends on core
│  ├─ mcp/                 # registry MCP server, depends on core and cli's library entry (`@ronneai/rmk/lib`)
│  └─ config/              # shared tsconfig, biome, vitest presets
├─ docs/
├─ biome.json
├─ turbo.json
└─ pnpm-workspace.yaml
```

Tooling: TypeScript everywhere, **Biome** for lint and format, **Vitest** for tests,
**Tailwind CSS** for styling, and **Playwright** for end-to-end tests of the main flows (setup,
login, submit, review, release).

### 9.2 Backend: domain-first clean architecture

```
apps/web/src/server/
├─ domains/
│  ├─ identity/            # users, roles, sessions, access tokens
│  │  ├─ actions/          # entry points called by server actions & API routes (validate input, authorize)
│  │  ├─ services/         # use-case / business logic
│  │  ├─ models/           # entities, value objects, zod schemas, types
│  │  ├─ repositories/     # data layer (Kysely queries), behind interfaces
│  │  └─ exceptions/       # domain errors (e.g. InvalidCredentialsError)
│  ├─ items/
│  ├─ submissions/
│  ├─ reviews/
│  ├─ releases/
│  └─ storage/             # StorageAdapter (local disk; S3 in M17)
├─ db/                     # Kysely instance, dialect factory, migrations
└─ http/                   # API route helpers: auth guard, error → HTTP mapping
```

- Dependencies point inwards: `actions → services → models`. Services depend on repository interfaces, not on Kysely directly.
- The Next.js server actions (web) and `app/api/v1/**` routes (CLI and MCP) are thin adapters over the same `actions`.
- Domain exceptions are mapped to HTTP status codes and UI errors in one place.

### 9.3 Frontend: feature-first

```
apps/web/src/
├─ app/                               # routes only; compose features
├─ features/
│  └─ submission-editor/
│     ├─ SubmissionEditor.tsx
│     ├─ SubmissionEditor.test.tsx
│     ├─ hooks.ts
│     ├─ types.ts
│     └─ components/
│        └─ composer-canvas/          # sub-component with its own hooks/types/tests
└─ components/
   └─ ui/                             # shared primitives: Button, Table, Modal, Tabs, Input, …
```

Everything that belongs to a feature lives in its folder. Anything used by more than one feature
moves to `components/` (UI primitives go in `components/ui`).

### 9.4 Database

- **Kysely**, with the dialect picked at runtime from `DATABASE_URL`:
  `better-sqlite3` (the default), `mysql2` for MySQL/MariaDB, or `pg`.
- One set of migrations, restricted to features all three dialects share.
  Dialect-specific behaviour (JSON columns, upsert syntax) sits behind small helpers in `db/`.
- CI runs the repository tests against all three databases, using service containers for MySQL and PostgreSQL.

**Portability rules** for every migration and query:

| Concern | Rule |
|---|---|
| Primary keys | ULIDs stored as `varchar(26)`, generated in the app. No auto-increment, so IDs are the same on all three databases and sort by creation time. |
| Timestamps | Stored in UTC. Columns are named `*_at`. |
| JSON | Stored as `text` and parsed in the repository layer. No JSON operators in queries. |
| Booleans | Avoided in favour of nullable timestamps (`disabled_at`, `revoked_at`, `yanked_at`). The one exception is Better Auth's `user.email_verified`, which it requires as a boolean. |
| Search | Case-insensitive `LIKE` on name, description and keywords, through a helper in `db/`. Full-text search over every item's content is planned as M22 ([142](../features/catalogue/142-search-index/SPEC.md), [144](../features/catalogue/144-search-file-contents/SPEC.md)): an index inside the server process, so the Docker image, the npm package and the bundles need nothing more (owner, 2026-10-29); the catalogue and `GET /items?q=` search on it. File contents come from `search_texts`, each listed version's text files written at publish (backfilled for older versions) and capped per version when indexed (8 KiB by default, from 144's benchmark, `RONNE_SEARCH_CONTENTS_MAX_KIB`; owner, 2026-12-03), so every process builds from the database, never from the artifacts ([144](../features/catalogue/144-search-file-contents/SPEC.md)); root may use an external engine instead (owner, 2026-12-02; [205](../features/catalogue/205-search-engine-settings/SPEC.md)–[207](../features/catalogue/207-solr-search/SPEC.md)). |
| Upserts | Only through the `db/` helper, which picks `ON CONFLICT` or `ON DUPLICATE KEY` for the dialect. |
| Strings | `varchar(n)` with an explicit length when indexed, because MySQL needs index lengths. `text` otherwise. |
| Foreign keys | Table-level constraints (`addForeignKeyConstraint`), never inline column `REFERENCES`: MySQL 8.4 accepts inline ones and silently creates nothing. A test rejects inline `.references(` in migrations. |

### 9.5 Auth

- **Library:** Better Auth with its Kysely adapter. It runs on all three databases and leaves room for OIDC/SAML SSO later (§14.3). It is wrapped by the `identity` domain, so the rest of the code never imports it directly.
- **Better Auth owns its tables:** `user`, `session`, `account` and `verification`, created through
  our migration set so all three databases share one schema. `role` and `disabled_at` are added to
  `user` as Better Auth additional fields. Password hashes live in `account`, as Better Auth expects.
- **Passwords** are hashed with argon2id, set through Better Auth's custom hash functions (its default is scrypt). New ones are checked against a bundled blocklist, and optionally Have I Been Pwned (196, §15 "Passwords"). Login is rate-limited: 5 attempts a minute per email, and per client IP behind a trusted proxy (006).
- **Web sessions** use httpOnly, secure, SameSite=Lax cookies, backed by Better Auth's `session` table.
- **Two-factor sign-in** (105) is Better Auth's `twoFactor` plugin (TOTP and ten backup codes),
  for password sign-in and, once 192 is built, after a social provider (a company provider relies
  on its own multi-factor). Its `two_factor` table and `user.two_factor_enabled` come from our
  migration `0025_two_factor`; the secrets are encrypted with a key from `AUTH_SECRET`, the only
  secret (the server refuses to start with `BETTER_AUTH_SECRETS` set), so `rotate-secret` and a
  restore under another secret turn everyone's two-factor off. Ronne adds what the plugin lacks:
  a code accepted once only, the sign-in limit on the second step, and root's requirement
  (`two_factor_policy`: optional, reviewers and root, everyone), which holds a covered person on
  `/account/security` on every page and server action until they enrol. A password alone gets no
  `rmk` token for a two-factor account (`two_factor_required`). Root resets someone's on Admin ›
  Users; `reset-two-factor` and `reset-root-password` do it from the server.
- **Identity providers** (106) are Ronne's own: root sets them up in Admin › Settings ›
  Authentication from a preset, tests and turns them on. The OpenID Connect flow (authorization
  code with PKCE, `state` and `nonce`, the ID token's signature) is Ronne's on `oauth4webapi`;
  Better Auth only opens the session, through a server-only plugin endpoint. A sign-in matches the
  provider's subject, then an exact verified email (linking; a social provider, once 192 is built,
  only for the domains it is the authority for, and never a root account), then a listed domain (creating a
  `user`, never root); groups give workspace roles. `password_sign_in` (`everyone`, `root_only`)
  holds only while a provider is on, root's password always works, and `disable-sso` turns every
  provider off. Who may get a new account is one rule for every way in (191): an instance-wide block
  list of email domains always wins, then each way in's own *creates accounts*, *allowed domains*
  (a list, or any) and *needs approval*.
- **Self-registration** (190) is off until root turns it on in Admin › Settings › Authentication.
  Better Auth's sign-up stays off (`disableSignUp: true`): Ronne's own `/sign-up` will keep the name,
  email and password hash in `pending_sign_ups` until a 6-digit code emailed to the address (189)
  is right, then write the same `user`, personal workspace and credential account as Create user,
  never root, with `email_verified` set. The person will then sign in as everyone does. Codes will be
  `email_codes` rows holding only an HMAC under a key from `AUTH_SECRET`, shared with 194 and 197.
- **CLI and MCP** use personal access tokens from our own `access_tokens` table in the `identity`
  domain, not a Better Auth plugin. A token looks like `rmk_<random>`; only its sha256 hash is
  stored, with an optional expiry. Tokens are sent as `Authorization: Bearer`. A disabled user's
  tokens stop working at once.
- **Authorization** is enforced in the `actions` layer from a single role-permission map
  (`identity/models/permissions.ts`). Instance permissions read `user.role` (`root`/`user`);
  workspace permissions (`submissions.create`, `.view_submitted`, `.review`, `.publish`,
  `versions.manage`) take the workspace of the scope the action is about and read the user's role
  there, from their memberships, loaded with the user on each request (091). Checking a workspace
  permission without a workspace doesn't type-check.

## 10. Data model (MVP)

IDs are ULIDs and timestamps are UTC (§9.4).

| Table | Key columns |
|---|---|
| `user` *(Better Auth)* | id, email (unique), name, email_verified, image, created_at, updated_at, **role** (`root`/`user`; moderator moved to `workspace_members` in 091), **disabled_at** |
| `session` *(Better Auth)* | id, user_id, token, expires_at, ip_address, user_agent, created_at, updated_at |
| `account` *(Better Auth)* | id, user_id, account_id, provider_id (`credential` for passwords; an identity provider's id for its subject, 106), password (hash), created_at, updated_at |
| `verification` *(Better Auth)* | id, identifier, value, expires_at |
| `access_tokens` | id, user_id, name, token_hash (unique), last_used_at, expires_at, revoked_at, created_at |
| `identity_providers` | id (PK, chosen by root, in the redirect URI), type (`oidc`), preset, name, enabled, config (JSON, no secret), secret_enc (AES-256-GCM, key from `AUTH_SECRET`), domains (JSON), link_by_email, groups_claim, tested_at, tested_by (set null), last_signed_in_at, failures, last_failure_at, last_failure_reason, created_by, created_at, updated_at (the version for conditional updates) ([106](../features/identity/106-oidc-sign-in/SPEC.md)) |
| `provider_group_mappings` | id, provider_id (cascade), group_name, workspace_id (set null: skipped and warned), role (`user`/`moderator`/`admin`), created_at (106) |
| `workspaces` | id, name (unique), description, visibility (`public`/`private`), is_global (true only on `global`, which every instance has, with a fixed id), created_by (set null), created_at, updated_at ([090](../features/workspaces/090-workspaces/SPEC.md)) |
| `workspace_members` | workspace_id + user_id (primary key; both cascade), role (`admin`/`moderator`/`user`; admin since 092), added_by (set null), created_at, updated_at. Every user but root has a `global` row; a root's rows are ignored ([091](../features/workspaces/091-workspace-roles/SPEC.md)). `source` is the identity provider whose group gave the row, null when set by hand (106). |
| `workspace_access_requests` | id, workspace_id (null for a name no workspace has, so asking can't tell names apart), workspace_name, user_id (both cascade), message, status (`open`/`approved`/`declined`/`cancelled`), decided_by (set null), reason, created_at, decided_at. At most one open per user and workspace, checked by the service under the requester's row lock (MySQL has no partial indexes) ([094](../features/workspaces/094-workspace-access-requests/SPEC.md)) |
| `scopes` | id, name (unique), description, workspace_id (not null, RESTRICT: every scope is in one workspace, `global` by default, 090), created_by (set null), created_at |
| `items` | id, scope_id, name, type, description, owner_id, download_count (counted by the tarball endpoint), listed_version_id, installable, last_published_at (the catalogue's listing, recomputed when versions or tags change, [018](../features/catalogue/018-catalogue/SPEC.md)), created_at — unique (scope_id, name) |
| `item_versions` | id, item_id, version, manifest (JSON), readme, files (JSON: paths, sizes, executable), notes, artifact_path, sha256, size, published_by, published_at, deprecated_message, yanked_at, yank_reason, submission_id, description, keywords, risk_flags (for search and the catalogue, 018). `readme` and `files` are copied at publish so pages never unpack an artifact ([015](../features/review/015-release/SPEC.md)) |
| `dist_tags` | item_id, tag, version_id — PK (item_id, tag) |
| `search_texts` | version_id (PK, cascade), files (JSON: `{ path, text }` per text file kept, in path order, `ronne.yaml` and the body file first, at most the cap in all), files_indexed, files_skipped, truncated, created_at: the text the search index reads for a version's files, written at publish and backfilled from the artifacts ([144](../features/catalogue/144-search-file-contents/SPEC.md)) |
| `user_onboarding` | user_id (PK, cascade), hidden_at, install_confirmed_at, completed_seen_at, updated_at: what a person did with the Getting started panel on Home; no row means nothing done; every step's own state is read from tokens, device grants and submissions, never stored here; in the data download and deleted on erase ([126](../features/web-ui/126-getting-started/SPEC.md)) |
| `feedback` | id, user_id (cascade), kind (`problem`, `idea`, `question`, `praise`), message (plain text, up to 4,000 characters), page (the path only, never a query; null if not sent), version, status (`new`, `handled`), handled_by (set null), handled_at, created_at: what a signed-in person sends to this instance's administrators (127); root reads it in Admin. Deleted with the sender's account (103) |
| `item_favorites` | user_id (cascade), item_id (cascade) — PK on both; created_at: a person's own favorites, at most 200, newest first; erased with the account and in the data download ([125](../features/catalogue/125-pins-and-favorites/SPEC.md)) |
| `item_pins` | id, workspace_id (null for the instance's Start here; cascade), shelf (not null: `instance` or the workspace's id, the shelf as a key a unique index can hold), item_id (cascade), position (dense, kept by the repository), created_by (set null), created_at — unique (shelf, item_id); at most 12 per shelf (125) |
| `version_dependencies` | version_id, depends_on_item_id, range |
| `submissions` | id, author_id, scope_id, name, type, item_id (null for new), base_version_id, rebase_conflicts (JSON paths a rebase left, [017](../features/items/017-change-proposals/SPEC.md)), status, created_at, updated_at, submitted_at. The manifest is the `ronne.yaml` in `submission_files` |
| `submission_files` | submission_id, path — PK (submission_id, path); encoding (`utf8`/`base64`), content (long text), size, executable, updated_at. Draft files live in the database; published packages go to the `StorageAdapter` |
| `submission_revisions` | id, submission_id, number, created_by, created_at: a snapshot on every submit and resubmit, which reviewers read and releases pack ([014](../features/review/014-review-queue/SPEC.md)) |
| `submission_revision_files` | revision_id, path — PK (revision_id, path); encoding, content, size, executable (as `submission_files`) |
| `review_events` | id, submission_id, actor_id, kind (`submit`/`resubmit`/`comment`/`request_changes`/`approve`/`reject`/`override`/`withdraw`), body, revision, created_at |
| `audit_log` | id, actor_id, action, target_type, target_id, metadata (JSON), ip_address, created_at; since [166](../features/operations/166-audit-context/SPEC.md) (owner, 2026-11-01), all written by `recordAudit`: request_id (compared byte for byte), via (`web`, `api`, `scim`, `cli` or `system`; null on older rows) and user_agent (cut to 256, control characters removed) from the request context; workspace_id passed by the services that record the event (where the thing is when it happens; required under test for every action the catalogue marks `inWorkspace`); outcome (`success`, `failed` or `denied`; `success` on older rows) from the action catalogue. The audit page filters by workspace and request ID and shows people by name; its actions check `audit.read` (007's `audit.view`, renamed). No foreign key on workspace_id, since an event outlives its workspace, and the user agent treated as personal data like the address, are Claude's, to confirm (166's Decisions 2 and 3) |
| `usage_daily` | item_id, day, version, tool, event, run_trigger, outcome, count — PK on all but count: daily usage totals from `rmk`, kept 90 days, nothing per person or project ([046](../features/usage/046-usage-telemetry/SPEC.md)) |
| `instance_settings` | key (PK), value, updated_by (set null), updated_at: settings root changes in the app, such as the usage policy; no row means the default (046) |
| `catalogue_revision` | id (PK, always 1), instance (a random id for this database, so a cache never takes another database's revision for its own), revision: one counter, raised in the same transaction as every change that can change a plugin feed (a release, a tag, a deprecation, a yank, a description), so a cached marketplace knows it's stale ([079](../features/plugin-feeds/079-plugin-feeds-at-scale/SPEC.md)) |
| `plugin_feeds` | tool (PK), size_bytes, plugins, build_ms, revision, built_at, warned_revision: what each tool's marketplace measured when it was last built, for the warnings and Admin › Settings (079) |

## 11. REST API sketch (`/api/v1`)

| Method & path | Purpose |
|---|---|
| `POST /auth/token` | Email + password → PAT (used by `rmk login`) |
| `DELETE /auth/token` | Revoke the current token |
| `GET /me` | Current user, with the workspaces they're a member of and their role in each (M13, [095](../features/cli-api/095-workspaces-cli-api/SPEC.md)) |
| `GET /workspaces` | The workspaces the caller sees, `global` first, with their role in each (null where they aren't a member, `root` for root) (M13, 095) |
| `GET /items?q=&type=&workspace=&page=` | Search; `workspace` narrows it to one workspace (M13, 095). With M22, `q` is ranked by the search index (`sort=relevance` by default, each item with `matches`: [142](../features/catalogue/142-search-index/SPEC.md)) |
| `GET /items/{scope}/{name}` | Item metadata, dist-tags, versions; `GET /workspaces/{workspace}/items/{scope}/{name}` for an item outside `global` (118), with the same paths under it |
| `GET /items/{scope}/{name}/{version}` | Version manifest + dependencies |
| `GET /items/{scope}/{name}/{version}/tarball` | Download the artifact (with an `X-Checksum-Sha256` header) |
| `POST /resolve` | Resolve a set of `{name, range}` to a flat, pinned dependency set; old names are read as the items' names now, and `renamed` lists every old name of what was resolved (118) |
| `GET /scopes` | The scopes a draft can be created in (M7, [037](../features/cli-api/037-draft-upload-api/SPEC.md)) |
| `POST /drafts` | Create a draft of a new item with its files, as the token's user (M7, 037) |
| `GET /drafts?name=` | The token's user's drafts, submissions sent back for changes, and submissions in review, of an item (M7, [051](../features/export-import/051-update-drafts-on-export/SPEC.md)) |
| `PUT /drafts/{id}` | Replace the files of the token's user's draft, or one sent back for changes, with an upload of the same item (M7, 051) |
| `POST /drafts/check` | Whether Submit would take each of the token's user's drafts (`ids` or `all`), with the group it goes with, and what's in the way (M7, [052](../features/items/052-bulk-submit/SPEC.md), [112](../features/items/112-dependency-cycles/SPEC.md)) |
| `POST /drafts/submit` | Submit those drafts in their groups (each with the author's own drafts it needs), each group all or none, and answer every result (M7, 052, 112) |
| `GET /usage` · `POST /usage` | Whether the instance accepts usage; report daily counts of installs, removals and runs (M9, [046](../features/usage/046-usage-telemetry/SPEC.md)) |
| `GET /feeds/{tool}/marketplace.json` · `GET /feeds/{tool}/plugins/{scope}/{name}/{version}.zip` (`/feeds/{tool}/workspaces/{workspace}/plugins/…` outside `global`, 118) | A tool's plugin marketplace and its plugin zips, for Claude Code, Codex and Cursor (M11, [077](../features/plugin-feeds/077-claude-code-marketplace/SPEC.md), [078](../features/plugin-feeds/078-plugin-feed-mirror/SPEC.md)) |

Editing, submitting, review, release and admin actions are only available in the web UI (as server
actions). The API reads, with two exceptions (owner, 2026-09-30): a token can **create a draft**
(M7), which is private to its author and reaches nobody until they submit it in the web app, and
**report usage** (M9), which only adds to daily totals.

**Conventions**

- **Errors** always use one shape, produced by the domain-exception mapper in `http/`:
  `{ "error": { "code": "item_not_found", "message": "…", "details": { … } } }`. `code` is a stable
  snake_case string that clients can rely on. The HTTP status carries the category (400, 401, 403,
  404, 409, 413, 422, 429).
- **Items carry their workspace** (M13, 095): search results, items and versions have
  `"workspace": { "name": "acme", "visibility": "private" }`, and names are full names:
  `@scope/name` in `global`, `@workspace/scope/name` elsewhere (118).
- **Pagination** is cursor-based: `?limit=` (default 20, max 100) and `?cursor=`. Responses include
  `nextCursor`, or `null` on the last page.
- **Versioning:** breaking changes go to `/api/v2`. `rmk` sends its version in `User-Agent`, and the
  server can reply `426` with a message when the CLI is too old. Since 118 `rmk` also sends
  `x-rmk-names: workspace`; an `rmk/…` without it gets `426 client_too_old` for an item outside
  `global`.

## 12. Security considerations

Items are instructions and code that run on developers' machines with their permissions, so the
review is the security boundary. The [threat model](../security/threat-model.md) goes through each
trust boundary, what stops each threat and the known gaps; the
[incident runbook](../runbooks/incident-response.md) says what to do when something goes wrong
(098).

- **Risk flags in review.** Submissions containing `hook`s, `mcp-server`s, `permission-policy` items (especially ones that *widen* permissions), `statusline` / `lsp-server` commands, executable scripts, network URLs or shell commands get a highlighted risk summary in the review view.
- **Security scan in review** (M20, [135](../features/security-ai/135-skill-scanner/SPEC.md)). When the operator installs NVIDIA's SkillSpector and root turns it on, each submission revision is scanned, statically by default (`--no-llm`: item content stays on the server; at most the dependency names and versions it declares go to OSV.dev, and not even that with the container wrapper's `--network none`). Semantic analysis by an LLM runs only when a provider is set up (by the operator in the environment or the settings file, or, planned in [136](../features/security-ai/136-scanner-settings-in-web/SPEC.md), by root in Admin › Settings with its API key encrypted at rest) and root chooses it, warned where the files go. The scan runs on a private copy of the files, with no shell, a short environment allowlist (never `DATABASE_URL` or `AUTH_SECRET`) and a timeout. Its findings sit beside the risk flags. Like them, it is advisory by default. Planned in [137](../features/security-ai/137-scan-gate-and-panel/SPEC.md): root can set a threshold score, and a revision that scores at or above it, or has no finished scan, can't be approved except by root's audited override.
- **No secrets in items.** `mcp-server` configs declare env var *names*. `rmk` asks for or reads the values locally and never uploads them.
- **Export sends only what the person saw** (M7). `rmk export` and the MCP export tools upload the files listed in the preview and nothing else: never `.env` files, keys, `.git` or symbolic links, never the value of an environment variable, and an item containing a known secret format is stopped ([native readers spec](../spec/native-readers.md) §3). Over MCP only items found in the tools' own folders can be exported, never an arbitrary path.
- **Writes by token** (M7, M9). A token can create drafts and report usage, and nothing else. Each draft is recorded in the audit log with the token's name; the request body, the number of drafts per person and the upload rate are limited ([037](../features/cli-api/037-draft-upload-api/SPEC.md)). A usage report adds to daily totals, stores nothing about who sent it, has a 256 KiB body limit and a rate of 60 per 10 minutes, and isn't audited ([046](../features/usage/046-usage-telemetry/SPEC.md)).
- **Integrity.** Published versions are immutable, and `rmk` checks sha256 checksums on every download and against `rmk.lock`.
- **Managed-file boundaries.** Renderers write only inside known target paths and never overwrite unmanaged content.
- **Audit log** for approvals, overrides, releases, tag moves, yanks, and user and role changes.
- **Our own supply chain.** Every dependency must have a license that lets anyone use and
  redistribute it, be on a current stable or LTS version, and have no known high or critical
  vulnerabilities. CI enforces this with license, audit and image checks, and pnpm holds back
  releases younger than 3 days. See the [dependency policy](../policies/dependencies.md).
- **Upload limits**, with path-traversal and symlink checks when unpacking. Defaults, which root can
  change in instance settings: 5 MB packed, 20 MB unpacked, 500 files, and 1 MB for any single file.
- **Private workspaces** ([093](../features/workspaces/093-private-workspaces/SPEC.md)). A private workspace's
  items, scopes and submissions are seen only by its members, in any role, and by root. To everyone
  else they don't exist: the web app, search, the registry API, tarballs, resolve, the MCP tools,
  the plugin feeds and "Used by" answer exactly as for an unknown name (404 and the same message,
  never "forbidden"), and nothing about them is counted. Every repository read takes the reader
  (a viewer), and a guard test fails when a read method doesn't filter. Only the workspace's own
  items can depend on its items; turning a workspace private is refused while released items
  outside depend on it. What private doesn't do: it isn't encryption, and the database and storage
  keep everything together, readable by whoever runs the instance; root sees every workspace; a
  name already written into someone's lockfile, or into an outside item's yanked version from
  before the workspace turned private, stays there; the audit log (root only) names private items;
  and a git mirror built with `rmk feed build --workspace` is only as private as the repository
  it's pushed to.

## 13. MVP scope & milestones

Each milestone is split into numbered features in [`docs/features/`](../features/README.md), each
filed under its main domain with its own `SPEC.md` and `PLAN.md`. Each milestone has a file in
[`docs/features/milestones/`](../features/milestones/README.md), and the index and those files track
their status (199).

| # | Milestone | Acceptance criteria |
|---|---|---|
| M0 | Scaffolding & install | Monorepo, Biome and Vitest in CI; `pnpm run setup` works end to end on all 3 DBs, including connection validation and root creation. |
| M1 | Auth & users | Login/logout; root creates, disables and re-roles users; PAT management UI. |
| M2 | Items & submissions | Create a draft of any type via form + file editor; submit; manifest validated by the shared schema. |
| M3 | Review & release | Review queue with diff and risk flags; approval rule (1 non-author moderator/root, root override); publish with semver bump and dist-tags; deprecate/yank; audit log. |
| M4 | `rmk` + Claude Code | `login`, `search`, `info`, `install`, `update`, `remove`, `outdated`; lockfile; renderer interface + golden-file test harness; Claude Code renderer for every item type. |
| M5 | Codex, Cursor, MCP | Codex and Cursor renderers with unsupported-type warnings; shared `.agents/skills` output; per-item support matrix in the web UI; registry MCP server and `rmk mcp-setup`. |
| M5b | Tier-2 platforms (on hold 2026-09-30 to 2026-11-22) | Copilot, Antigravity CLI and Gemini CLI, and Devin renderers ([028](../features/renderers/028-copilot-renderer/SPEC.md)–[030](../features/renderers/030-devin-renderer/SPEC.md)), each with a reader for `rmk export`, run counting, plugins and plugin feeds. |
| M6 | Visual composer and npm | React Flow canvas editing `dependencies`; round-trips to `ronne.yaml`; shown as a text diff in review. `rmk` and the MCP server published to npm under `@ronneai` ([034](../features/install/034-npm-packages/SPEC.md)). |
| M7 | Export from your tools (after the MVP) | A skill, agent, command, rule or MCP server written in Claude Code's files (and skills in `.agents/skills`) is sent to the registry as a draft with `rmk export` or from inside the AI tool; the person chooses the scope and sees every file before it's uploaded; local dependencies are detected and offered for export too; submitting stays in the web app ([037](../features/cli-api/037-draft-upload-api/SPEC.md)–[041](../features/export-import/041-export-dependencies/SPEC.md)). |

## 14. Future topics

### 14.1 Linking Ronne instances (federation) — post-MVP

**The problem.** A company may run several instances: a central platform-team instance and one per
department, or a public community instance plus a private company one. Without linking, every team has
to re-create the same items by hand.

**The idea.** An instance can declare another instance as an **upstream**, much like npm upstreams or
apt sources:

- **Mirror mode.** The downstream pulls selected items or scopes, such as `@platform/*`, from the upstream on a schedule.
  - Pulled versions arrive as **submissions** in the local review queue, so local moderators still decide what is allowed. This preserves the "humans control" principle.
  - Once approved, the downstream stores its own copy of the artifact, so it keeps working if the upstream goes offline.
- **Proxy mode** (simpler, less control). `rmk` asks the local instance, which resolves any missing item from the upstream on demand. This fits trusted upstreams only.

Each upstream is configured with a URL, a service token and a scope allow-list.
Federation is only safe with **release signing** (below): the downstream needs proof that an artifact
really was published by the upstream.

### 14.2 Signing releases — post-MVP

**Checksums vs. signatures.**
- **Checksum (sha256), already in the MVP.** Proves the file wasn't corrupted or altered *between the server and your machine*. If the server or its storage is compromised, the attacker simply replaces both the file and the checksum.
- **Signature.** Proves *who* published the version. The release process signs the manifest and checksum with a private key, and `rmk` verifies them with the matching public key. A tampered artifact fails verification even when it is served by the real server.

**Options**

| Option | How it works | Fit |
|---|---|---|
| **Instance key (ed25519 / minisign)**, recommended | `setup` generates a key pair per instance and the private key signs every release. `rmk login` pins the instance's public key, and every install verifies against it. | Works offline and air-gapped; no external services; natural for self-hosting and federation (downstreams pin the upstream key). |
| Publisher keys | Each moderator or publisher has their own key, and the signature records exactly who released a version. | Stronger accountability, but users must manage keys. |
| Sigstore (keyless) | Signatures are tied to an OIDC identity and recorded in a public transparency log. | Needs internet and an OIDC provider; less suited to private instances. |

Recommended path: an instance key first (small effort, big gain). Publisher keys can be added later.

### 14.3 SSO — planned as M16

Planned as M16 after M13 (owner, 2026-10-06): two-factor sign-in, OIDC, `rmk login` with the
device flow, then SCIM ([features 105–108](../features/milestones/M16-company-sign-in.md)). SAML and
LDAP stay later, if requested.

Using a library instead of hand-written auth makes SSO an add-on rather than a rewrite.
**Recommended: [Better Auth](https://www.better-auth.com/).** It supports email/password, generic OIDC
and SAML via its SSO plugin, and has a native Kysely adapter, so it works on all three databases.
**Built (106):** OpenID Connect, with the flow on `oauth4webapi` and Better Auth opening the
session; its SSO plugin wasn't used (it loads SAML libraries whatever is configured, keeps the
client secret in clear and sends no `nonce`: 106's Decision 3).

| Protocol | Covers | Suggested phase |
|---|---|---|
| **OIDC** (generic) | Google Workspace, Microsoft Entra ID, Okta, Keycloak, Authentik, Auth0 | **First.** One integration covers most identity providers (IdPs). |
| SAML 2.0 | Legacy enterprise IdPs, ADFS | Second, if requested |
| LDAP / Active Directory | On-prem directories without OIDC | Later |
| SCIM | Automatic user provisioning and deprovisioning from the IdP | M16, after OIDC |

Design points:
- **Root keeps control.** Root configures the IdP and either pre-creates users, as today, or allows just-in-time creation for chosen email domains with a default role of `user`. IdP groups can optionally map to a workspace role (user, moderator or admin; never root, 106). Built in [191](../features/identity/191-account-creation-rules/SPEC.md): a provider can also create accounts for any domain (never with link by email, except 192's authority rule, once built) and make them wait for root's approval, under the instance's block list.
- **Emergency access.** Email/password stays available, at least for root, so a broken IdP can't lock everyone out.
- **CLI login for SSO users.** `rmk login` can't ask SSO users for a password. It uses the **OAuth device flow** instead: it prints a code and a URL, the user approves in the browser, and the CLI receives a personal access token. The email/password prompt stays for local accounts.
- **One place to manage it (owner, 2026-10-15).** Admin › Settings gets tabs (Usage, Plugin feeds, Authentication, [122](../features/web-ui/122-settings-tabs/SPEC.md)). The Authentication tab holds the two-factor policy (105), the identity providers and the password sign-in policy (106) and SCIM (108). A provider is an instance of a *provider type* (OpenID Connect first; SAML or LDAP would be another type), set up from a preset with the redirect URI and step-by-step instructions shown beside the form, and tested before it can be turned on. Root's password sign-in can never be turned off, and `rmk-server disable-sso` is the way back from a broken provider.
- **Two-factor is for password sign-in** (105, built: §9.5): a company provider's sign-in relies on the provider's own multi-factor. After a social provider (Google, LinkedIn), Ronne asks for its own whenever the account has it on (192, being built). The CLI's device flow is `rmk login --web` (107), and `rmk login` falls back to it for accounts without a password or with two-factor.

### 14.4 Other future topics

- **More platforms.** Tier-3 community renderers via the `PlatformRenderer` interface (§3.3).
- **Native plugin feeds.** Planned as M11 for Claude Code, Codex and Cursor (§3.3). Copilot, Antigravity, Gemini CLI and Devin feeds are part of their renderers' features (028–030, owner, 2026-11-22).
- **Install telemetry** (a policy root sets per instance, off by default), so moderators can see which items are used. The MVP only counts artifact downloads on the server, for the home page's "Most used" (018). Designed in §14.6; planned as M9.
- **Running it safely** (M14): a threat model and an incident runbook, `rmk-server backup` and `restore`, structured logs, and OpenTelemetry when it's configured. Encryption at rest is the disk's or the database's (and the bucket's with S3), documented rather than built into the app.
- **Privacy and data lifecycle** (M15): retention for IP addresses and sessions, erasing a user by anonymising them (the audit log keeps a pseudonym), and a download of a person's data, for Quebec's Law 25, PIPEDA and the GDPR.
- **More than one replica** (M17): rate limits counted in the database, S3-compatible storage, and no state that must be shared left in one process's memory.
- **Planned on 2026-10-29** (owner), in this order: toasts, a notification center and an upgrade check for root (M21); languages root turns on and off, and the instance default (141, M19); global search (M22); MCP servers referenced from items and installed with them (M23); AI providers shared by the scan and AI triage of submissions (M24); pushing the catalogue to git repositories for any tool (M25, building on 078); importing from other marketplaces (M26). The index in [`docs/features/`](../features/README.md) has the features and their dependencies.
- **Planned on 2026-11-01** (owner), from a governance review of the code, in this order: governance foundations (M28: a setup code for new servers, a token lifetime policy and tokens revoked on recovery, reasons for root's overrides, workspace consent before an AI provider sees private items, backups encrypted by default, and the audit log's request, channel, client, workspace and outcome); evidence and least privilege (M29: more audit events, an audit export, an auditor role, token scopes, review provenance and risk shown before `rmk` installs, MCP writes tied to what the person saw, secrets checked in every file); trust and hardening (M30: release signing as §14.2 designs it, signed release files, container hardening); configurable governance (M31: workspace policies that tighten the instance's, approvals by risk, exceptions with an end date, settings history, an access report, session policy, service accounts, a tamper-evident audit log, alert rules and scheduled backups). The index in [`docs/features/`](../features/README.md) has the features and their dependencies.
- **Planned on 2026-12-02** (owner): system monitoring for root (M34): an Admin › System page with the process, host, database, storage and jobs ([202](../features/operations/202-system-status/SPEC.md)), the services Ronne reaches, probed over the network ([203](../features/operations/203-service-probes/SPEC.md)), and 7 days of history kept in the database ([204](../features/operations/204-system-history/SPEC.md)).

### 14.5 Decided out of scope for now

- Importing items from external/public marketplaces was on this list until 2026-10-29; it is planned as M26, where an import is always a draft that goes through review. (Existing `.claude` folders were on it until 2026-09-30; exporting the person's own items from them is M7. Cursor's and Codex's own formats are feature [043](../features/export-import/043-codex-cursor-readers/SPEC.md).)
- Notifications by email or webhooks. In-app notifications are planned as M21 (2026-10-29).

### 14.6 Usage telemetry — post-MVP

The owner's item overview mockup (2026-09-30, [045](../features/catalogue/045-item-overview-dashboard/SPEC.md))
shows usage the registry can't know today. 045 builds the page without it; this section records
what each number needs, so M9 ([features 046, 047](../features/README.md)) starts from it.

**What the mockup shows, and where each number would come from**

| Number | Meaning | Source today | Needs |
|---|---|---|---|
| Total installs, "in N active repository projects" | Projects that have the item installed now | None: the server counts tarball downloads only (019), which include CI and reinstalls | `rmk` reporting `install` and `remove` (046); per project only later (see "Later" below) |
| Harness distribution (Cursor 62% · Claude 28%) | Which AI tools the installs are for | None | The targets of each reported install (046) |
| Invocations (30 days), average per day, success rate | How often the item actually runs, and how often that ends well | None: `rmk` isn't in the loop when a tool runs an agent or a skill | A usage hook that `rmk` installs next to the item, per tool, reporting a run and its outcome (046) |
| Daily execution volume (14 days, with the peak) | Runs per day | None | Invocation events, aggregated per day (046, 047) |
| Harness breakdown (runs per tool) | Runs by tool | None | The tool in each invocation event (046) |
| Invocation triggers (PR webhook, manual `/review`, agent sub-delegation) | What started each run | None | The hook event's kind: a slash command, the model choosing it, another agent delegating, a headless or CI run (046); not every tool says which |

**How it could work**

- **Root decides, per instance** (owner, 2026-09-30; it was "opt-in, always" until 046 was being
  built). On **Admin › Settings**: `off` (a new instance's default), `choice` (on unless the person
  runs `rmk telemetry off` or sets `RMK_TELEMETRY=0`) or `required` (nothing turns it off). `rmk`
  prints a notice the first time it reports to a registry. The Documentation (on the website since
  088) says exactly what is sent, and `rmk telemetry preview` prints it.
- **What an event carries:** the item and version, the tool, the event (install, remove, run), for a
  run its trigger and outcome (success, error, cancelled) when the tool reports them, the day and a
  count. **Never** prompts, file contents, paths, project or repository names or ids, branch names,
  user names or environment values.
- **Where it goes:** to the instance it was installed from, and nowhere else (`POST /api/v1/usage`,
  with the person's token; batched, rate-limited, dropped silently when offline). Self-hosted data
  stays self-hosted.
- **What is stored:** daily totals per item, version, tool, event, trigger and outcome, kept 90 days.
  Raw events aren't kept, and nothing per person or per project is stored.
- **Invocations need hooks.** `rmk telemetry on` adds one `rmk`-managed hook to each tool's
  user-level settings, which counts runs of `rmk`-installed items only. Which events each tool exposes
  changes often: check the vendor docs before building (as for renderers, §3.3). As of 2026-09-30,
  Claude Code reports skills, commands, agents and MCP servers; Codex and Cursor report agents and MCP
  servers but no skill or command runs, so those count installs only there
  ([046](../features/usage/046-usage-telemetry/SPEC.md)). Since then, Copilot (2026-11-22, [028](../features/renderers/028-copilot-renderer/SPEC.md))
  reports skills, agents and MCP servers, and Antigravity and Gemini CLI (2026-11-23, [029](../features/renderers/029-gemini-antigravity-renderers/SPEC.md))
  report skills the model uses, agents and MCP servers; a command a person types isn't counted in
  any of the three.
- **Success rate** only where the tool reports how a run ended; otherwise it isn't shown.

**On the item page ([047](../features/usage/047-usage-on-item-page/SPEC.md)):** installs and runs over 30
days replace 045's downloads and versions cards, Works in shows each tool's share, and a Usage card
(daily runs, by tool, trigger and outcome) appears on the Overview as soon as an item has any
reported install or run in 30 days (root can set a minimum), with a note saying the numbers come from `rmk` where the instance collects usage. The
Versions page shows runs and installs per version.

**Decided (owner, 2026-09-30):** a usage policy root sets per instance (off by default; people
choose, on unless they opt out; or required); run hooks added by `rmk install` with a notice; no
projects for now; 90 days of daily totals; any token may report usage; installs only where a tool can't report runs; usage shows from any event in 30 days, or from a minimum root sets, to
everyone signed in; the home page's "Most used" stays on downloads.

**Later: counting projects.** "Installed in N active projects" needs a project id, which 046 leaves
out (owner, 2026-09-30). The design, for when it's picked up:

- **The id:** SHA-256, with a fixed prefix, of the project's normalised `origin` remote (scheme,
  credentials, port and a trailing `.git` dropped; host lowercased, so the HTTPS and SSH forms of one
  repository match), or of the folder path when there's no remote. The URL and path never leave the
  machine.
- **On the server:** HMAC of that hash under a key derived from `AUTH_SECRET`, so a copy of the
  database can't be matched against guessed repository URLs; a table `usage_projects` (item, project,
  tool, version last reported, first and last day, removed day).
- **Active:** installed, not removed, and seen (an install, a run, or a daily `present` that any
  `rmk` command in the project sends) within 30 days.
- **Shown:** counts only, never per project, from a minimum number of projects (5 was proposed), with
  active projects per version on the Versions page.
- **Choices still open then:** the remote versus the folder path only (simpler, but every clone
  counts), user-scope installs (one per person?), and whether "Most used" moves to active projects.

## 15. Decision log

| Topic | Decision | Rationale |
|---|---|---|
| License | MIT | Maximizes adoption and forks |
| CLI binary | `rmk` | Short; `ronne` / `ronneai` reserved |
| Delivery to AI tools | Canonical `ronne.yaml` → per-platform renderers via `rmk`, plus a registry MCP server | Single source of truth; works in the terminal and inside the agents |
| Item types | All current customization types: skill, agent, rule, command, hook, mcp-server, permission-policy, output-style, statusline, lsp-server, bundle; canonical hook events | Cover everything the platforms support; degrade with warnings where a platform lacks a type |
| Platforms | Goal: any. Tier 1 in MVP (Claude Code, Codex, Cursor); tier 2 (Copilot, Gemini/Antigravity, Devin Desktop) on hold from 2026-09-30, taken off hold on 2026-11-22 (owner) at full parity with tier 1: renderer, reader, run counting, plugins and feeds per tool (028–030); tier 3 community | Pluggable `PlatformRenderer`; prefer cross-tool standards (Agent Skills, AGENTS.md, MCP) |
| Copilot's files (028) | Skills and commands in `.github/skills/`, not the shared `.agents/skills/`; MCP servers in `.mcp.json` (left to Claude Code's key when both are targets); hooks one `.github/hooks/<n>.json` per item, a tool filter Copilot can't name (web search) dropped with a warning; `always` rules as sections of `.github/copilot-instructions.md`, `glob` rules as `.instructions.md` files; plugins write rules to `com.github.copilot/rules/` though the CLI 1.0.114 didn't load them; run counting from the CLI's real payloads, the hook naming its event; nothing for VS Code's Local harness (owner, 2026-11-22) | Of the skill folders, VS Code's Copilot harness reads only `.github/skills/`, and of the MCP files only `.mcp.json` (the CLI reads both too); within VS Code, only the deprecated Local harness (removal February 2027) reads `.agents/skills/`, prompt files and `.vscode/mcp.json`; the CLI and VS Code's Copilot harness both run Claude Code's hooks; Copilot's hook matchers are anchored regular expressions over its own tool names (an MCP tool is `<server>-<tool>`, seen on the CLI 1.0.114); an `applyTo: "**"` instructions file applies only while Copilot works on files, the repository-wide file always; Copilot's hook payloads don't name their event |
| Antigravity's and Gemini CLI's files (029) | Two renderers, `antigravity` (`.agents/`, user `~/.gemini/config/`, the CLI's settings in `~/.gemini/antigravity-cli/`) and `gemini` (`.gemini/`, `GEMINI.md`); Antigravity's MCP secrets left out with a warning; `manual` rules as skills for Antigravity; an agent written for both Antigravity and Devin; in a project, with Codex or Gemini CLI as a target, Antigravity leaves `always` and `glob` rules to `AGENTS.md`/`GEMINI.md` and `model` rules to the shared skill, and in the home folder `always` and `glob` rules to Gemini CLI's `~/.gemini/GEMINI.md`; plugins and extensions in the git mirror with no marketplace file; the real CLIs as local test targets, never dependencies (owner, 2026-11-22) | Gemini CLI still ships (v0.70.0, 2026-11-19) for Code Assist Standard and Enterprise and paid API keys, while Antigravity replaced it for everyone else; their folders, tool names and hook formats differ; Antigravity documents no environment-variable references in MCP configs and reads `AGENTS.md` and `GEMINI.md` as always-on; neither documents a marketplace format a third party can serve |
| SSO | OIDC first via Better Auth, then SAML if requested; CLI uses the device flow. Planned as M16 after M13, with two-factor sign-in before it and SCIM after it (owner, 2026-10-06). Managed on an Authentication tab in Admin › Settings, with provider types, presets and setup instructions (owner, 2026-10-15). Built in 106 with the OIDC flow on `oauth4webapi` and Better Auth only opening the session, not its SSO plugin (2026-10-16). New accounts are always `user` in `global`; a company provider links an existing account by email only within its own domains, root's included (social providers, 192 being built: "Web sign-in"); group mappings may raise roles in `global`; a provider's session lasts 24 hours; CI uses a fake provider (owner, 2026-10-17) | One OIDC integration covers most IdPs; companies evaluating Ronne ask for SSO, MFA and deprovisioning together |
| Out of scope for now | Notifications by email or webhooks. Import from external marketplaces and in-app notifications are no longer out since 2026-10-29: see "Import" and "Notifications" below. Exporting a person's own local items is no longer out: see "Export" below; S3 storage is no longer out since 2026-10-06: see "Artifacts" | Keep MVP focused |
| Backend | Next.js monolith with a domain-first clean architecture; server actions + `/api/v1` | One deployable to self-host; the domain layer stays framework-independent |
| DB access | Kysely; SQLite (default) / MySQL-MariaDB / PostgreSQL chosen at install | One query layer and one migration set across three dialects at runtime |
| Approval | 1 approval from a moderator of the item's workspace (091), or root, who isn't the author; root override is audited. In the author's own personal workspace (114, owner, 2026-10-09) a submission is approved as it's sent, recorded as the author's own approval (`self_approve`, audited with `self: true`), never queued, and its versions are marked not reviewed (so is an override there, which can only be root's on its own submission); the four-eyes check moves to moving a scope out of it ([115](../features/workspaces/115-move-scopes/SPEC.md)): a scope with not-reviewed versions moves only on the answer of root or a target admin other than its asker, and approving marks them reviewed by that person (`reviewed_by`). Root's override always gives a reason, on the review page and in Approve many when the selection has overrides; an ordinary approval's message stays optional ([163](../features/review/163-override-reasons/SPEC.md), owner, 2026-11-01; optional for both since 054) | Four-eyes review without slowing small teams. In a personal workspace only its owner and root can see or install anything, so a second reviewer protects nobody; the review happens where others would start using it. An override is the one approval nobody else checks, so it says why |
| Roles | Root is instance-wide; admin (092), moderator and user are roles per workspace, in `workspace_members` (owner, 2026-10-05, [091](../features/workspaces/091-workspace-roles/SPEC.md)). Every check about an item, a submission or a scope is made in its scope's workspace; drafting, proposing and submitting need membership; reading, installing and depending stay open in public workspaces. Today's moderators became moderators of `global`. A removed member keeps read and withdraw on their own. A workspace's admins manage its members, scopes and description (owner, 2026-10-07), and rename it (owner, 2026-10-09, 113); nobody changes their own membership | A team moderates its own items without moderating everyone's; nobody loses access to what's public |
| Release | Separate step after approval: publisher picks the semver bump and dist-tag (`latest` default) | npm/apt-style control over what `latest` means |
| Artifacts | Immutable `.tgz` + sha256 on local disk behind a StorageAdapter; S3-compatible storage planned as M17 (owner, 2026-10-06, [110](../features/milestones/M17-more-than-one-replica.md)) | Simple to self-host; several replicas need storage they all reach |
| Composition | React Flow visual composer over manifest `dependencies` | Visual UX, but reviews stay text diffs |
| Monorepo | pnpm + Turborepo (`apps/web`, `packages/{core,cli,mcp,config}`) | Shared core between web, CLI and MCP |
| MCP server and `rmk` | `packages/mcp` imports `@ronneai/rmk/lib`, `rmk`'s install pipeline as functions (plan, apply, lockfile, state, registry access), and never `rmk`'s command layer; nothing else outside core crosses packages (owner, 2026-09-29, [027](../features/cli-api/027-registry-mcp-server/SPEC.md)). The export pipeline (find, plan, upload) is exported the same way ([038](../features/export-import/038-rmk-export/SPEC.md), 2026-09-30) | The server plans and applies installs exactly as `rmk` does, so one pipeline serves both and they can't drift; moving it into core would put file-system and network code into what the web app imports |
| Front-end | React, Next.js, Tailwind, Biome, Vitest; feature-first folders; shared `components/ui` | From the requirements |
| Auth schema | Better Auth owns `user`/`session`/`account`/`verification` (plus `role`, `disabled_at`); argon2id via custom hash; PATs in our own `access_tokens` table | Don't fight the library's schema; keep token format and revocation under our control |
| Scopes | Every item is scoped; root creates scopes, each in a workspace (`global` by default, 090), and so do a workspace's admins (092), which makes anyone able to create scopes in their own personal workspace (114), and a scope can move to another workspace (115), and an item to another scope of its workspace (owner, 2026-10-27, [134](../features/items/134-move-items/SPEC.md): any member asks, the workspace's moderators, admins or root move it at once or answer, never their own request; versions unchanged; a name taken in the target scope refuses it; within one workspace only); the members of its workspace propose in it (091); `owner_id` is informational. Scope names are unique per workspace, not across the instance (owner, 2026-10-09, [118](../features/workspaces/118-workspace-in-names/SPEC.md)) | Review is the gate, so membership is per workspace, not per scope: per-scope membership would add admin work without adding safety |
| Workspaces | A level above scopes: workspace › scope › item (owner, 2026-10-05, [090](../features/workspaces/090-workspaces/SPEC.md)). Called workspace, not namespace; no `workspace_id` on items (the scope carries it). It was not part of item names until 118 (owner, 2026-10-09): items are named `@workspace/scope/name`, `@scope/name` in `global`, and scope names are unique per workspace, since several teams each want a `test` or `devops` scope. Every instance has `global`, public, which can't be changed or deleted; root creates, edits and deletes empty workspaces. Root and a workspace's admins rename it (owner, 2026-10-09, [113](../features/workspaces/113-rename-workspaces/SPEC.md)), `global` excepted: its items take the new name, every old one kept as an alias (see Old names), and its drafts and submissions not released yet take the new names; the workspace's own old name gets no redirect and answers as unknown, so it can be taken again, and a private workspace's new name isn't told to anyone who knew the old one. Roles per workspace came with 091 (see Roles), managing members with 092, and private visibility with 093 (see Private workspaces). Every user has one personal workspace (owner, 2026-10-09, [114](../features/workspaces/114-personal-workspaces/SPEC.md)), made with the user and named from their email: private always, only its owner a member (its admin), never deleted, no members, requests, visibility or Delete; root still manages it but isn't flooded with them (root's lists leave out other people's unless one is named). Scopes move between workspaces (owner, 2026-10-09, [115](../features/workspaces/115-move-scopes/SPEC.md)): asked by the source's admins (a personal workspace's owner) or root; at once (unless it carries not-reviewed versions: see Approval) for root and for an admin of `global` moving into `global` (two confirmations, the second typing the scope's name), and for an admin of the target or into one's own personal workspace (one); otherwise a request answered by the target's admins or root (root alone for `global` and personal workspaces), listed with the requests to join and counted in the nav. A name clash in the target refuses the move until the asker gives the scope a name free there, which the move takes. A move is refused rather than breaking anything, checked when asked and again at approval under the release's locks: released items outside a private target that depend on the scope's, or the scope's own dependencies on another private workspace; what the asker can't see is counted, never named. Its items take the target's names, the old ones kept as aliases; nobody moves a scope into someone else's personal workspace. Everything about workspaces is under Workspaces, not Admin (owner, 2026-10-11, 115): `/workspaces` lists them (every one for root, with New workspace and the Kind filter) and `/workspaces/<name>` is each one's page, for everyone who sees it, its options, tabs and scope actions shown only to those allowed; `/admin/workspaces` and its pages redirect there, and Admin is root's again, so a workspace's admin has no Admin menu; Admin › Scopes went too (owner, 2026-10-11), as every scope is created, edited and moved on its workspace's page. The sidebar's switcher sets a current workspace (owner, 2026-10-11, [120](../features/workspaces/120-workspace-filter/SPEC.md)): one the person is a member of, kept in a cookie and checked against their memberships on every request, that the Catalogue, Reviews and My submissions show, and New item starts in; `?workspace=` in the URL is the truth (a link shows what it says, an empty one meaning every workspace), Show all clears it, the sidebar's counts don't follow it, and it's web only (`rmk`, MCP and the API have none). It starts at All workspaces, so nothing disappears until someone chooses, and a stale choice (a workspace left, renamed or deleted) counts as All workspaces too. It narrows what's shown, never what's allowed: a workspace you can't see filters to nothing, worded as for a name no workspace has | One instance can serve several teams whose items are kept apart. Since 118 a team names its scopes as it likes, at the cost of longer names outside `global`; old names stay (see Old names), so nothing installed breaks. The current workspace (120): someone on a team works mostly in one workspace and shouldn't pick it again on every page, while links still show what they say |
| Old names | When an item's name changes, every old name is kept as an alias of the item: it installs, resolves, redirects and finds the item for those who see it, and nobody else learns where it went. An old name is reserved for good: no other item can take it, and refusals say only "taken" to who can't see the item. `rmk install` and `update` move a project to the new names; an old `rmk` gets `client_too_old` for names outside `global`; a moved item is a new plugin, with "Moved from" for 30 days (owner, 2026-10-09, [118](../features/workspaces/118-workspace-in-names/SPEC.md)). 118's migration changed names, giving items outside `global` their workspace, and renaming a workspace ([113](../features/workspaces/113-rename-workspaces/SPEC.md)) does, and so does moving a scope to another workspace ([115](../features/workspaces/115-move-scopes/SPEC.md)); a scope moved back takes its earlier names again. Moving an item to another scope does too (134), and an item moved back takes its earlier name again. Every name change of an item (134's moves, 115's, 113's renames, 118's migration) is kept in `item_name_history`, written in the change's own transaction and backfilled from the aliases, for the item page's History tab, which shows a name in a workspace the reader can't see as hidden (owner, 2026-10-27) | Names change without breaking lockfiles, dependencies or links, and a name nobody can see can't be taken over to serve something else under it |
| Private workspaces | A workspace is public or private (owner, 2026-10-05, [093](../features/workspaces/093-private-workspaces/SPEC.md)). A private one's items are seen only by its members, in any role, and root, and to anyone else answer as an unknown name (not found, never forbidden). Its items can be dependencies only of its own items; an item may depend on its own workspace's and on public ones (`dependency_not_visible` otherwise, only for someone who sees the dependency). Only root changes visibility: turning private is refused while released items outside depend on its items, and turning public asks first; both are audited and change the catalogue revision. Every repository read takes a viewer, and a guard test enumerates the read methods | Teams can keep internal items on a shared instance without a second instance. Not found rather than forbidden, so a name can't be probed; depending only inward, so a public item never stops installing for people who can't see what it needs. Visibility isn't encryption: see §12 |
| Pre-releases | Real semver pre-releases (`1.1.0-beta.1`) under a non-`latest` tag (`next` by default); first stable is `1.0.0` | Matches npm behaviour users already know |
| Secrets | rmk never stores secret values; rendered configs reference env vars and rmk reports missing ones | No secrets on disk from us; every platform reads env vars |
| Managed content | Markers in files that allow comments; `.rmk/state.json` with hashes for JSON/TOML keys; stop on user edits unless `--force` | JSON can't hold markers; hashes detect local edits safely |
| Resolver | One version per item per install scope; when the newest versions in range conflict, it falls back to older ones, setting aside a version whose dependencies asked for a losing range, item by item in name order, and fails when no choice it reaches works, its bound is reached or the first try keeps changing versions, with the first try's error; a request that resolved before resolves to the same versions; a missing item or tag never starts the search, one the first try asked for is reported before any version is set aside, and one met along the way ends that path, older versions past it untried (owner, 2026-10-08 and 2026-10-09, [#141](../issues/141-resolver-backtracking/SPEC.md)); cycles resolve, one version each, since [112](../features/items/112-dependency-cycles/SPEC.md) (they failed until 2026-10-08); only what the requests reach is installed; any type may depend on any type (§3.1, 096) | Rendered paths are named per item, so versions can't coexist; a later release of a dependency must not break an item that installed before, and the first conflict names the newest versions' ranges, which is what an author can change |
| Agents and skills in frontmatter | A skill names the agent that runs it as Claude Code does, `agent: @scope/name` in its `SKILL.md`, and that sets the dependency: unquoted is accepted and saved quoted, and the save adds it to `ronne.yaml`. Claude Code gets the installed name and `context: fork`; an agent's skill dependencies become `skills:`, preloaded; the `.agents/skills/` copy (Codex, Cursor) drops both keys with a warning; `rmk export` reads a skill's local `agent:` as a dependency (owner, 2026-10-05, [097](../features/items/097-frontmatter-references/SPEC.md)) | Writing the name where the tool reads it is how people set it; only Claude Code has either key (Codex, Cursor and the Agent Skills standard don't), so they're kept out of the shared copy |
| Dependencies between types | Any item may depend on any other item, of any type; the form, `@` in markdown and the Canvas view are on every type; a bundle still lists at least one; self-dependencies are refused, and cycles are allowed since [112](../features/items/112-dependency-cycles/SPEC.md) (refused until 2026-10-08). It was "dependency types restricted" (bundle on any, agent on five types, skill and command on MCP servers, the rest on nothing) until the owner changed it, 2026-10-05 ([096](../features/items/096-any-dependency/SPEC.md)) | People should compose what works for them. Renderers never read `dependencies` (each item is rendered by its own type), so the rule protected nothing at install; released `rmk` versions parse a manifest whatever its schema says, so they install these items too |
| Submitted and released together | Submit on an item submits it with the author's own drafts it depends on, through the chain; Release releases it with every dependency not yet released, all approved; one transaction each, all or none; bulk submit and release in the same groups; items that need each other allowed (owner, 2026-10-08, [112](../features/items/112-dependency-cycles/SPEC.md)). Until then a dependency went first: in review before its dependent was submitted, released before it (056), and cycles were refused | Half a group in review or released leaves the rest unable to follow: a released item whose dependency never comes can't be installed |
| MCP writes | Two steps: `plan_*` tools return a plan, `apply_plan` writes it. Uploads too: `plan_export` returns the plan, `export_items` sends it ([039](../features/export-import/039-mcp-export-tools/SPEC.md)) | AI tools ask permission before a call, so the plan must be visible first |
| DB portability | ULID keys, UTC timestamps, JSON as text, `LIKE` search, upserts via a helper | Keeps one migration set working on all three databases |
| API conventions | One error shape with stable codes; cursor pagination; `/api/vN` versioning. Reads, plus creating a draft (M7); every `POST` body has a size limit ([037](../features/cli-api/037-draft-upload-api/SPEC.md)) | Stable contract for `rmk` and the MCP server |
| Commit format | `[type] NNN: Description` (or `[type]: Description` without a feature); types `docs`, `feat`, `chore`, `bugfix`; same format for PR titles, checked in CI and by a local hook | Squash merges make the PR title the commit on `main`; the feature ID links history to `docs/features` |
| Planning | One folder per feature, `docs/features/<domain>/NNN-slug/` with `SPEC.md` and `PLAN.md`, under its main domain (`domains.json`; 199, owner, 2026-11-22: was one flat folder); one file per milestone in `docs/features/milestones/` and a short index, one row per feature, instead of one long index (73 KB) every feature read; specs only for the current and next milestone | Specs stay next to the work and outlive the schedule; no duplicated acceptance criteria |
| Setup command | `pnpm run setup` (not `pnpm setup`, a pnpm built-in); non-interactive mode for Docker/CI. Since 036 it shares its steps with the web setup and is the terminal alternative; it doesn't ask for the setup code (161): whoever runs it is on the server | Avoids silently running pnpm's own command |
| Web setup | The first visit to an instance that isn't set up opens the setup in the browser (`/setup`): database with a connection test, public address, root account, then the install shown step by step, then sign-in; no restart afterwards; `pnpm run reset-setup` puts a development clone back to "not set up" ([036](../features/install/036-web-setup/SPEC.md), owner 2026-09-29). Every step asks for a one-time setup code (owner, 2026-11-01, [161](../features/install/161-setup-code/SPEC.md); open to the first visitor from 036 until then): 128 random bits made when the server starts and isn't set up, kept in the data folder (`setup-code`, 0600) and printed in the server's log at every start until set up, by the install script (which, on this computer, opens `/setup#code=…`) and by `setup-code`; checked in constant time and rate-limited; deleted once root exists. The terminal setup doesn't ask | `docker compose up -d` from one file, or `pnpm dev` from a clone, ends in a working instance without a terminal step. A server installed with a domain serves its setup on the internet until its owner finishes it, so being first to the page can't be enough; the code is shown only where the operator looks |
| Docker | `node:26-trixie-slim` (the target LTS, pinned by digest; 24 until 2026-11-20, 188), standalone Next.js, state and config on one `/app/data` volume, migrations on start, the web setup until set up (036; before that, a "run setup" screen). Published to Docker Hub as `ronneai/marketplace` (amd64 and arm64, the npm packages' version, tags `X.Y.Z`/`X.Y`/`X`/`latest`, provenance and SBOM attestations) by the release workflow, after each image was run and scanned ([035](../features/install/035-docker-hub-image/SPEC.md), 2026-09-29). `compose.yaml` runs the official Caddy image in front of it, always: the app's port isn't published, `TRUST_PROXY=true`, no proxy in front of Caddy trusted unless `RONNE_TRUSTED_PROXIES` says so, the Caddyfile inline in `compose.yaml` ([080](../features/install/080-docker-https/SPEC.md), 2026-10-03) | One volume to back up; upgrades apply migrations automatically; one file (`compose.yaml`) is enough to run it, and "Ronne 0.1.0" means one thing on npm and Docker Hub |
| Easy install (M12) | One command to install, with Docker or without it, on macOS and Linux (Windows: WSL 2 or a Linux VM, with `rmk` and `rmk-mcp` on Windows itself; owner, 2026-10-14, feature [121](../features/install/121-no-windows-server/SPEC.md), which withdrew the Windows service, installer, winget and `install.ps1`; since [#222](../issues/222-windows-foreground/SPEC.md), owner, 2026-10-22, `rmk-server` also runs on Windows in a terminal, without a service, best-effort): Caddy always in front of the app in `compose.yaml` (80/443 inside; host ports 7650/7651 by default, 80/443 with a domain and automatic certificates); an install script, run as `curl -fsSL https://www.ronne.ai/marketplace/install.sh | sh` (the site redirects to the latest GitHub release, which holds the only copy; 2026-10-04); the server as `@ronneai/marketplace` with the command `rmk-server`; services through systemd and launchd; Homebrew and `.deb`/`.rpm` packages with Node.js bundled (the Homebrew tap on hold, owner 2026-10-05: 085 ships the `.deb` and `.rpm`, and `install.sh` installs them without Docker on Debian, Ubuntu, Fedora and RHEL) (owner, 2026-10-03; [080](../features/install/080-docker-https/SPEC.md)–[085](../features/install/085-unix-packages/SPEC.md), guide in [`docs/runbooks/install.md`](../runbooks/install.md)) | HTTPS was the hardest step of a self-hosted install, and port 3000 often clashes; TLS stays out of the app image, which keeps running as non-root on 3000; `rmk-server` pairs with `rmk` and avoids the reserved `ronne`/`ronneai`; no paid signing, per the dependency policy; no Windows service, installer or bundle, as the owner can't test them and they were the costly, security-sensitive part (the clients stay, with a Windows CI job of their own); `rmk-server` in a Windows terminal came back (#222) once a person ran it there with `npx` and 0.4.0 stopped them upgrading, checked by the install job on `windows-latest` |
| Design system | One system from the brand and the Stitch design notes (kept locally in the git-ignored `docs/UI-Mocks-Materials/`; the rules and tokens are in 032's spec): Inter (replaced Manrope in 158, owner, 2026-10-31) and IBM Plex Mono self-hosted, mono only for machine values; flat (no shadows); teal as the single accent; no red, yellow or green alerts; light and dark themes, light by default, switched by a toggle (no "follow the OS" mode, owner decision 2026-09-27) ([032](../features/web-ui/032-design-system/SPEC.md)). Four exceptions, all tokens or vendor assets: the syntax colours (044), the usage charts' per-tool colours (047), the item type colours (054), and the social providers' brand buttons, each brand's standard button in its own colours and logo, as static assets with no vendor script (192, being built; owner, 2026-11-20). The navigation, in a header strip until then, is a left sidebar from `lg` (Discover, Governance & reviews, Tools; a workspace switcher that opens a workspace rather than filtering; folds into an icon rail), and the Menu sheet below (owner, 2026-10-11, [119](../features/web-ui/119-sidebar-navigation/SPEC.md)) | Consistent pages from M1 on; no font CDN for a self-hosted product |
| Phones and tablets | Every page works from 360px wide with no sideways page scroll; 44px touch targets and 16px fields on a coarse pointer; nothing only on hover; dialogs full screen on phones. Reading, reviewing, releasing, tokens and admin work fully on a phone; drafts are edited with the form and the text editor, the composer graph is read-only below `md`, and unsaved draft edits are kept in the browser until saved; Ctrl/⌘ plus the wheel zooms the canvas. Checked by phone and tablet projects in the end-to-end tests (M10, [065](../features/web-ui/065-mobile-foundations/SPEC.md)–[075](../features/web-ui/075-mobile-sign-off/SPEC.md); owner, 2026-10-02). Install to home screen comes after M10 | Links to items and reviews are opened on phones; a moderator should be able to read a diff and decide without a desk |
| Draft files | In the database (`submission_files`), not a folder on disk; published `.tgz` files still go to the `StorageAdapter` | A save is one transaction with the manifest, and one database backup covers everything; the upload limits keep rows small ([012](../features/items/012-submission-editor/SPEC.md)) |
| File editor | CodeMirror 6 rather than Monaco, plus single-file upload and `.zip` import | Much smaller, easier to theme with our tokens and usable on phones; `.zip` import brings in existing skill folders ([012](../features/items/012-submission-editor/SPEC.md)) |
| Withdraw | Allowed until release, including from `submitted` and, since 2026-10-02, `approved`; it asks to archive (restorable, private to the author) or delete for good (only with no review history; audited) (owner, 2026-10-02, [057](../features/items/057-withdraw-archive-delete/SPEC.md)) | Pulling back a submission that isn't released is harmless: approval freezes its files for release, and withdrawing doesn't change them ([013](../features/items/013-submit-withdraw/SPEC.md)); closed submissions shouldn't pile up, but a conversation with reviewers is a record worth keeping |
| Review decisions | Request changes and reject, each with a required reason, from each row of the review queue and on the review page, never in bulk; shown disabled with the reason on the reviewer's own submission; the author sees the latest reason at the top of their page (owner, 2026-10-02, [058](../features/review/058-review-decisions-everywhere/SPEC.md)) | Reviewers couldn't find them on the review page alone; each reason is about one submission (054) |
| Web sign-in | Email and password; tokens don't sign in to the web; "Forgot?" points to a root reset, or to a reset by email when root turns it on (194; owner, 2026-11-20): a 6-digit code (190's email codes) that only opens the next step, then the account's two-factor when it has one, then a new password on a page that works once for 10 minutes. It never signs anyone in; it ends every session, revokes access tokens unless the person unticks the box, and emails a notice. Every address gets the same answer; root accounts never get a code and reset on the server (`reset-root-password`). The setting needs working email and an Instance contact. Outgoing email is built in 189, for security notices (sign-up codes with 190, reset codes with 194; "Email" below). People can create their own account when root allows it (190; "Self-registration" below). A session or access token that a password check opens is kept only while that password is still the account's: checked once it's written, holding the account's row that every password write holds, through two-factor's second step too, and Change password writes only over the password it checked (200; owner, 2026-11-29); a provider sign-in checks no password and isn't covered. Social providers (192, being built; owner, 2026-11-20): *Google* (any Google account) and *LinkedIn* are presets on 106's OIDC type, beside the company ones. A social provider links an existing account by email only for addresses it is the authority for (Google: `gmail.com` and `googlemail.com`, and a Workspace domain only when the ID token's `hd` equals the address's domain; LinkedIn: none), and never links a root account by email (a link that already exists signs in, owner, 2026-11-29); the authority counts only for the preset's own issuer; anyone links one from Account › Sign-in methods after their password and two-factor (or, with no password, through a provider already linked). After a social provider, Ronne asks for the account's own two-factor whenever it is on, before any session exists; company providers keep skipping it (106). New accounts follow 191's rules for that way in | Tokens stay machine credentials, so a leaked token can't open a browser session |
| Passwords | 12 to 128 characters, no composition rules, and every new password (sign-up, Change password, the reset by email, root's typed password for a user, setup and `reset-root-password`) checked against a blocklist bundled with Ronne: common and breached passwords of 12 characters or more from a permissively licensed list built by a script from a pinned source, context words (the instance's name, `ronne`, `rmk`, `marketplace`, the address and the person's name) and repeats, runs and keyboard rows; generated passwords aren't checked. Root may also turn on Have I Been Pwned's anonymous range check (only the first 5 characters of the SHA-1, with padding; off by default; failing open after 3 seconds). A right password found on the list at sign-in, or by the range check at most once a day, holds the account until the person chooses a new one (128's hold, reason `breached`), with a notice by email (196; owner, 2026-11-20) | NIST SP 800-63B-4 §3.1.1.2 asks for a blocklist and a change when a password is known to be compromised; the offline list keeps that without sending anything out, and the privacy choice stays with root |
| Email changes | A person changes their own email only with their password, their two-factor code when it's on, and a 6-digit code sent to the new address (190's email codes); the old address is told every time, with the new one masked, and the new one gets a confirmation; the other sessions, open password resets and open codes end. A taken address looks exactly like a free one (its owner is emailed, no working code is sent). Root changes someone's email on the user page with a reason and no code, and both addresses are told. Emails an identity provider owns (SCIM, a company provider) are refused. Erasure replaces every address the account has had in its audit records (197; owner, 2026-11-20) | A session alone mustn't move an account to an inbox an attacker controls (OWASP re-authentication); the old address is the only warning a person gets (NIST SP 800-63B-4 §4.6); the page mustn't reveal who has an account |
| Login rate limit | Ronne's own limiter on the sign-in action: 5 attempts a minute per email, and per client IP only with `TRUST_PROXY=true`; Better Auth's HTTP sign-in is not served. Counted in the database since 109 (M17, "Rate limits" below), so replicas share the count and a restart doesn't empty it | Better Auth's limiter skips server actions, and without a trusted proxy the client IP can be forged ([006](../features/identity/006-web-sign-in/SPEC.md)) |
| CLI login | `rmk login` exchanges email and password for a token (`POST /api/v1/auth/token`), and `rmk login --token` accepts one made in the web app; browser-based login waits for SSO's device flow | Matches the MVP and the mock's `--token`, without new endpoints before SSO |
| Which registry | `--registry`, then `RMK_REGISTRY`, then the project's (`registry` in `rmk.config.json`, then `rmk.lock`), then the user's default; `rmk install` records the registry in `rmk.config.json`, and `rmk login --registry` makes it the default (owner, 2026-10-01, [cli-files](../spec/cli-files.md)) | Tokens are personal and stay per machine, but the registry belongs to the project, so teammates and several instances on one machine each get the right one; before this the project's `registry` was documented but unused, and a second login left the old default |
| Roots | Several roots, as peers: setup creates the first, and any root can give any role (root included) and disable or reset any account but their own; at least one active root always remains, enforced under row locks; `pnpm run reset-root-password` (with `--email` when there are several) recovers one. It was "Single root" (008) until the owner changed it, 2026-10-02 ([059](../features/identity/059-multiple-roots/SPEC.md)) | One person away or locked out shouldn't stop the instance being run; no roots at all would reopen the web setup, so the last one is protected |
| Renderer output | Renderers are pure: they return the changes to make (files, folders, JSON and TOML keys, JSON array elements, Markdown sections), and `rmk` applies them and records each in `.rmk/state.json`. There is no `remove()`: removing undoes exactly what the state file recorded ([021](../features/renderers/021-renderer-harness/SPEC.md)) | One place decides what may be written or deleted, and renderers stay testable with golden files |
| Item contents on the item page | The item page reads the shown version's `.tgz` from the `StorageAdapter` to show its files (Overview and Files tabs), checked against its sha256 and not counted as a download; web only, no API or MCP endpoint per file yet ([044](../features/items/044-item-contents/SPEC.md), owner, 2026-09-30) | People should see exactly what they would install; copying every file into the database at release would duplicate the artifact |
| Download counts | The tarball endpoint adds one to `items.download_count` per download; nothing about who downloaded is stored. The home page ranks "Most used" by it | The owner wants most used items on the home page (2026-09-28); a server-side count needs no telemetry from `rmk`, which stays opt-in and post-MVP |
| Usage telemetry | A policy root sets per instance on Admin › Settings: off (a new instance's default), people choose (on unless they run `rmk telemetry off` or set `RMK_TELEMETRY=0`) or required (nothing turns it off); `rmk` prints a notice the first time it reports to a registry, and `rmk install` adds a run hook to each tool's user-level settings when reporting is on; daily totals only, kept 90 days, nothing per person or project; any token may report; shown on the item page from any event in 30 days (root can set a minimum), to everyone signed in; "Most used" stays on downloads (owner, 2026-09-30, [046](../features/usage/046-usage-telemetry/SPEC.md), [047](../features/usage/047-usage-on-item-page/SPEC.md)) | The instance owner decides what their instance collects; counts only, so moderators learn what's used without the instance learning who uses it or where; projects can come later (§14.6) |
| Access tokens | `rmk_` + 43 base64url characters, SHA-256 hashed, 30/90/365 days or no expiry within the longest lifetime root sets, at most 50 active per user, bearer only on `/api/v1`. No token scopes: every token reads as its user and may create drafts and report usage (owner, 2026-09-30, [037](../features/cli-api/037-draft-upload-api/SPEC.md), [046](../features/usage/046-usage-telemetry/SPEC.md)), and submit its user's drafts for review (owner, 2026-10-01, [052](../features/items/052-bulk-submit/SPEC.md)). Root sets the longest lifetime on the Authentication tab (owner, 2026-11-01, [162](../features/identity/162-token-lifetime-policy/SPEC.md)): 30, 90 or 365 days or no limit, and for reviewers and root (counted as the two-factor policy counts them) the same or shorter; defaults 365 and 90 days (the separate cap for reviewers and the defaults are Claude's, to confirm: 162's Decisions 1 and 2). Account › Tokens, `rmk login` and the device flow honour it (the last two give 90 days, or the cap when shorter); a request for more is refused (`token_lifetime_too_long`). Shorten sets older tokens' expiry to the earlier of their own and now plus the cap, never revoking them. Root sees a person's tokens on their page and can revoke one. Changing your password (a box, ticked by default) and root's two-factor reset revoke the account's tokens | Recognizable by secret scanning; revocable; no cookies on the API. Submitting is the first thing a token does that other people see; it stays without scopes because each submit is audited with the token's name, rate-limited, and `rmk` and the MCP tool ask the person first. A lifetime root sets keeps a token from outliving its purpose, and reviewers' and root's reach most, so theirs may be shorter; recovering an account must stop a stolen token as well as a stolen session |
| Export | A person's own local items go to the registry as **drafts**, from `rmk export` and the MCP tools `plan_export` / `export_items`; the person chooses the scope; submitting stays in the web app; an item `rmk` installed and the person edited, or their own item whose name is published, becomes a change proposal merged onto its base version ([042](../features/export-import/042-export-change-proposal/SPEC.md)); skills first, then agents, commands, rules and MCP servers from Claude Code's files (owner, 2026-09-30, M7: [037](../features/cli-api/037-draft-upload-api/SPEC.md)–[041](../features/export-import/041-export-dependencies/SPEC.md)). "Native plugin export" was renamed "native plugin feeds" to free the word | People write items in their tools first; rebuilding them by hand in the editor is the step that keeps them out of the registry. A draft is the safe landing: nothing is visible to others until its author submits it |
| Exporting again | `rmk export` and the MCP export tools update the person's own draft of the same item (same name and type, and for a proposal the same base), or one sent back for changes, replacing its files; one in review is left alone; `--new-draft` makes a separate draft (owner, 2026-10-01, [051](../features/export-import/051-update-drafts-on-export/SPEC.md)) | Drafts no longer pile up or fill the 50-draft limit when a person keeps working in their tool; review stays untouched, and a different item or base stays a different draft |
| Native readers | The reverse of a renderer, in `packages/core`: pure, read-only, and lossy only with a warning per dropped field; secrets and environment values never leave the machine ([native readers spec](../spec/native-readers.md)) | The mapping tables are the renderers' reversed, so both directions stay in step, and the web app could use the readers later |
| Dependencies on export | Detected from what an item uses; the person is asked and exporting them too is recommended; a dependency counts at submit once it's released, or when it's the submitter's own open submission, and the submitter's own drafts are submitted with it (another author's item counts once it's published, [089](../features/items/089-dependency-picker-rule/SPEC.md), owner 2026-10-05); its range is checked at release, where the unreleased dependencies are released with it ([112](../features/items/112-dependency-cycles/SPEC.md), owner 2026-10-08); rejecting a dependency offers to request changes on its dependents. The pickers (the form, `@` in markdown, the canvas) offer the person's own items in any state and others' published ones (089) ([041](../features/export-import/041-export-dependencies/SPEC.md), 2026-09-30; relaxed by [056](../features/items/056-pending-dependencies/SPEC.md), owner 2026-10-01) | An exported item should work where it's installed; released still means installable, and an item and its dependencies no longer take one full round each |
| Dependencies | Permissive licenses only (MIT, ISC, BSD, Apache-2.0 …; CC-BY-4.0 for data); no copyleft or paid tools; latest stable/LTS; CI license + audit + image scans; pnpm release-age delay, build allowlist, trust policy | Ronne must be freely redistributable and must not ship known vulnerabilities |
| Packages | `@ronneai/{marketplace,rmk,mcp,core}`, all at one version; binaries `rmk`, `rmk-mcp` and `rmk-server` (the server, `@ronneai/marketplace`: the standalone web app assembled into the package at pack time, with `better-sqlite3` and argon2 as its only dependencies so npm installs each platform's build; owner, 2026-10-03; [082](../features/install/082-server-npm-package/SPEC.md)); Node 26 LTS target (since 2026-11-20, 188), 22 LTS minimum from 22.14.0 (23.6.0 on 23), the first with the N-API 10 `better-sqlite3` needs (2026-11-20, [#315](../issues/315-node-22-14-minimum/SPEC.md)); Docker amd64 + arm64 | Unscoped `rmk` is taken on npm; the owner holds `@ronneai` on npmjs.com (as on GitHub), not `@ronne` (confirmed 2026-09-27) |
| Package registry | Publish to npmjs.com under `@ronneai`; not GitHub Packages as the install source (a mirror there is possible later). The command stays `rmk` | GitHub Packages only takes the repository owner's scope (`@ronneai`), and installing from it needs a GitHub token with `read:packages` and an `.npmrc` registry line, even for public packages: too much friction for a CLI anyone should install with one command |
| Native plugin feeds | Released items are offered as plugin marketplaces: every installable item is a plugin (with its dependencies; a bundle with its members), built from the renderers' output. Claude Code reads a live marketplace from the instance with a token (`headersHelper: rmk auth headers`); Codex, Cursor and Copilot (028) get a git mirror written by `rmk feed build`, which also carries Antigravity's plugins and Gemini CLI's extensions without a marketplace file (029); the feed needs a token like the rest of `/api/v1` (owner, 2026-10-03, M11: [076](../features/plugin-feeds/076-plugin-builders/SPEC.md)–[078](../features/plugin-feeds/078-plugin-feed-mirror/SPEC.md)). Since 093, each caller's marketplace holds what they can see, and the mirror holds public workspaces only unless `--workspace` names a private one the token's user sees | People install from inside their tool; only Claude Code can add a plain HTTPS source, and Codex, Cursor and Copilot only add git repositories; serving git from the web app would mean a git implementation for no gain over a mirror. Approval and immutable versions are unchanged, since only released versions are built |
| Plugin feeds at scale | One Claude Code marketplace per instance, not one per scope. The marketplace is cached in memory per catalogue revision and, since 093, per visibility key (the private workspaces the caller sees that have a released item, since 114, so users whose personal workspace is empty share the public one; everyone with only public ones shares one; root's is root's own; at most 32 marketplaces kept), each build records its size and time (the revision's largest is kept), and root is warned past 80% of Claude Code's limits (4 MiB, 5 seconds). Only Claude Code's route is capped at 5 MiB; past it, the git mirror (078), which has no such limit, is the way. Per-scope marketplaces are built only when the benchmark shows a warm build of 5 seconds or more at 5,000 items or fewer, or a real instance shows a warning (owner, 2026-10-03, [079](../features/plugin-feeds/079-plugin-feeds-at-scale/SPEC.md)). Measured the same day: at 10,000 items the marketplace is 4.8 MiB, a warm build 1.5 s on PostgreSQL, and a cached answer under 5 ms; neither trigger is met | One entry is about 400–500 bytes, so 5 MiB is near 10,000 items, far above a curated registry's expected size. Splitting costs every user (several marketplaces to add, dependencies across them), and time is likelier than size to run out first, which a cache fixes for everyone |
| Documentation | On the website, `https://www.ronne.ai/marketplace/docs`, from the `ronne-web` repository, in English, Portuguese and French; the app keeps its inline helpers, whose Learn more (and Docs) open the website in a new tab, and its old `/docs` addresses redirect there. The install scripts live under `https://www.ronne.ai/marketplace/` (owner, 2026-10-05; 088) | One copy, readable before installing and in three languages; the app stops carrying a second one that could drift |
| Languages | The web app's own text comes in English (the default and the source), Brazilian Portuguese and Canadian French, chosen per person, not per URL: the profile (`user.locale`, set on Account › Language by `setLanguageFromForm`), else the `ronne-locale` cookie (set by the public `/language` route behind the sign-in page's links, and by that same form), else the browser's `Accept-Language`, else English (owner, 2026-10-20; the instance's default once 141 is built). `next-intl` with message files `apps/web/messages/<locale>/<namespace>.json`; a missing message shows English and CI fails on it (parity test with ICU placeholders), and a raw-text lint rule (Biome plugins) covers the whole of `apps/web/src` bar the server, the API, tests and the styleguide (133). Platform labels only: item content, what people write, `rmk`, the MCP server and the API stay as authored (an error keeps its code and English message; the web shows `errors.<ClassName>` when it exists). Timestamps keep their numeric form in every language (`time-text.ts`, 049), numbers follow the language (ICU `{count, number}`). The Documentation links carry the person's language (`/pt/marketplace/docs`). Built in 129 (foundation, shell, Account, sign-in), 130 (Catalogue, item page, Workspaces pages, their action texts and errors, and the helpers on them), 131 (drafts, submissions, reviews, versions, releases), 132 (Admin, Settings, the setup wizard) and 133 (sign-off; the Portuguese and French were reviewed by agents, owner 2026-10-27, and a read by native speakers stays possible with the same kit). Decided at the sign-off (owner, 2026-10-27): the styleguide stays English and outside the rule (a developer reference); there was no instance default language (a possible later feature, then planned in 141 below); text the server, a driver or `@ronneai/core` writes stays English (core's checks and risk flags, the identity domain's OIDC presets and test results, the setup's database check). Built in [141](../features/web-ui/141-language-settings/SPEC.md) (owner, 2026-10-29): root sets the instance default language, whether people may choose, and which languages are offered, in Admin › Settings › Languages; the default replaces English as the last fallback | Teams that don't work in English can use the marketplace in their own language without changing what authors publish; one language per person, so a shared link looks the same to everyone |
| Home and the instance notice | Home is ordered top to bottom, each part only when it has something to show: the search box with a link per item type that has released items, getting started (126), Waiting for you, favorites and pinned shelves (125), Recently published, Most used; an instance with nothing released says so and points root at creating a scope (the global workspace's page) and submitting the first item, everyone else at submitting one or asking a moderator. Root sets one **instance notice** in Admin › Settings › Notice: one message of up to 500 characters on one line, plain text with up to 3 links written inline as `[words](address)` (`https://` or a path starting with a single `/`; no HTML), a tone (Information, light blue, or Warning, amber) and shown on or off, saved as `instance_settings.notice` and audited as `settings.notice` without the text. It shows under the header of every signed-in page (not on the sign-in page); each person dismisses it with a ✕ icon inside the box, remembered per browser in the `ronne-notice` cookie as the revision, which rises when the message or tone changes so it returns for those who closed the old one. It is root's own text and is not translated (owner, 2026-10-20 and 2026-10-21). Information notices across the app are now light blue (`info` tokens), joining red for errors and amber for warnings. Built in 124 | A place for root to tell everyone something (a maintenance window, "this is a demo") without a banner that can't be closed or that nobody reads twice; a first screen that says what to do next; links inside the sentence read naturally, and only one exact shape ever becomes a link, so the text can't carry HTML or an unsafe address |
| Pins and favorites | Three levels of "start with these" (owner, 2026-10-20): **root** pins items for the whole instance (**Start here**), a **workspace's admins** (and root) pin for their workspace, and **anyone** keeps private **favorites**. Two tables, not one: `item_favorites` (`user_id`, `item_id`, `created_at`; at most 200 per person; erased with the account and in the data download) and `item_pins` (a shelf: `workspace_id` null for Start here, plus `shelf`, the same shelf as a key that a unique index can hold, `instance` or the workspace id; `position`, dense and kept by the repository; at most 12 per shelf), both keyed by item id so renames and aliases never break them and both gone with the item. Who may pin is `pins.manage_global` (root) and `pins.manage` (a workspace's admins, root), checked on the server before anything else; only items released and installable can be pinned or favorited, and only items of a **public** workspace can go on Start here (turning a workspace private takes its items off it in the same step, audited, and the dialog says so first). **Visibility is applied at read**: a pin or favorite of an item the reader cannot see is simply not returned, so a pin reveals nothing; an item no longer installable drops out of the shelves (a pin stays in Manage as Not available, a favorite is kept hidden). Pins are audited (`pin.added`, `pin.removed`, `pin.reordered`; group `pin`), favorites are not. Shown on Home (Your favorites, Start here, Pinned in the current workspace), on a workspace's page, and as the catalogue's `?favorites=1` filter; the star works without JavaScript (a form). Built in 125 | A way for root and a workspace's admins to say "try these first" without a curated list of text, and a private list for each person to come back to; the checks at read mean a private workspace's items never leak through a shelf, and two tables keep who writes, who reads and who is erased separate |
| Getting started checklist | A slim light-teal **banner** on Home (the inline helpers' `--popover` colour; progress ring, "Getting started · 2 of 4 done", the next step and its one button, a Hide icon) and a **steps dialog** with the four steps and this instance's own `rmk` lines (owner, 2026-10-21, after a first version that put the whole list on the page). Steps: an access token that isn't revoked (009); `rmk` connected, a token used or a device grant approved (107); an item installed, **by the person's word** (`install_confirmed_at`), because downloads are a count per item and usage telemetry is daily totals with nothing per person (046), so neither can tick a step for one person; and an optional draft (012). One table, `user_onboarding` (`user_id` PK with cascade, `hidden_at`, `install_confirmed_at`, `completed_seen_at`), holds only what no other table says; each step is read from tokens, grants and submissions at render, so nothing is back-filled. Steps 1-3 done shows "You're set up" once, then nothing; Account's **Show getting started again** brings it back. In the data download and deleted on erase. Hide, the install button and Show again are forms (no JavaScript); the dialog and copy buttons need it. Built in 126. Home, its shelves and the Catalogue also show items as **compact cards in an auto-fill grid** (cards at least 17rem wide, at most five to a row, so a card keeps its shape while the window is resized; the name in two lines, the date at the right of the version row, a two-line description, a copy icon instead of the command box, no Workspace/Scope line because the full name says it), and the Catalogue has **Grid view** and **List view** (`?view=list`, the earlier full cards) | New people had a page of items and no path to install one; the checklist is read from real data, never claims what it can't know, and stays one slim row until someone asks for the steps |
| Feedback | **Send feedback** in the sidebar's Tools group (the Menu on a phone) opens a dialog (a page at `/feedback` on a phone and without JavaScript, with `?from=<path>`) where anyone signed in picks a kind (**Problem**, **Idea**, **Question**, **Praise**, four icon tiles; owner, 2026-10-22), writes up to 4,000 characters and may include the page they are on (**the path only**, never a query, and only a page of the app). It goes to **this instance's administrators**, nowhere else: root reads it in **Admin › Feedback** (a server data table with search, kind and status filters, a detail dialog, bulk **Mark handled** and **Delete**, and a count of new ones beside the link, like Reviews). One table, `feedback`, with the sender, kind, message (**plain text, never HTML**), page, app version and a status (`new`, `handled`). Sending is limited to **10 an hour** per person (counted in the database since 109). Marking handled and deleting are audited (`feedback.handled`, `feedback.deleted`, one event per row with its id, **never the text**); sending isn't. Private by design: no history for the sender, no thread, no email. **Personal data**: it is in the data download (104), **deleted** (not pseudonymised) when the account is erased (103), and handled feedback is purged after `retention_feedback_days` (default **365**, counted from when it was handled; new feedback is never purged). Built in 127 | The owners of an instance, a team or a demo, need to hear what is wrong, missing or good from the people using it, without a ticket system or leaving the app; a message may hold personal data, so it follows the person's own privacy rules and is shown as text |
| Password change at first sign-in | A password root creates or resets is known to root, so root can ask the person to replace it (owner, 2026-10-20): the **Ask them to choose a new password when they sign in** box on Create user and Reset password is **checked by default** (unchecking is allowed and audited), and a user's page (123) shows the request with **Ask for a new password** and **Stop asking for a new password** (no password change). It is `user.password_change_required_at`, set by root and cleared when the person sets their own. While it is set, **every page** of the app frame, every server action but sign-in, sign-out, the language, closing a notice and the change itself, and the data download are held on `/account/password` (which keeps `next`, `/device`'s code included), and the API answers **`403 password_change_required`** for the account's tokens on everything but `GET /api/v1/me`. The **password comes before two-factor** (105). The new password must differ from the temporary one; the change ends the person's other sessions and is audited (`user.password_changed` with `required: true`). Accounts with no password (SSO, SCIM), the setup's root and `rmk-server reset-root-password` are never asked. Built in 128 | Root hands over a password, so only someone else knows it; asking for a new one at the first sign-in makes it the person's alone, without email or expiry rules; the hold is the two-factor hold's mechanism, so one guard test lists every page |
| Personal data | Kept only as long as needed: root sets retention for IP addresses and sessions (since 166 an audit event's user agent goes with its address, Claude's, to confirm: 166's Decision 3); an erased user is anonymised (email and name replaced, credentials deleted, IPs cleared, and since 166 their events' user agents) and their items and audit events stay under the pseudonym; a person can download their data. Planned as M15 after M13 (owner, 2026-10-06, [102–104](../features/milestones/M15-privacy-and-data-lifecycle.md)) | Law 25, PIPEDA and the GDPR expect retention limits, erasure and access; deleting rows would break the audit log and published items' history |
| Scheduled jobs | Run inside the server, under a lease in a `jobs` table (one conditional `UPDATE`, 15 minutes, renewed per batch), and as a terminal command for cron (`rmk-server purge`, `RONNE_JOBS=off` to leave it to cron); the retention purge first (owner, 2026-10-18, [102](../features/operations/102-retention/SPEC.md)) | A small instance needs nothing else; an operator with cron and several replicas chooses where it runs; a lease row is the one lock all three database kinds share, and a lost connection costs at most the lease |
| Operations | A threat model and an incident runbook; `rmk-server backup` and `restore` with a restore test in CI, in one portable archive Ronne writes and reads for every database kind (no `pg_dump` or `mysqldump` needed, and a SQLite instance can move to PostgreSQL or MySQL; 2026-10-11, [099](../features/operations/099-backup-restore/SPEC.md)); JSON logs; OpenTelemetry only when configured; encryption at rest left to the disk, the database or the bucket. Planned as M14 after M13 (owner, 2026-10-06, [098–101](../features/milestones/M14-run-it-safely.md)). Planned in [165](../features/operations/165-encrypted-backups/SPEC.md) (owner, 2026-11-01): `backup` encrypts by default, `--plain` by name | Companies check these before they run Ronne; app-level encryption would add key management for little gain over the platform's; native dump tools aren't in the image or bundles and must match each server's version |
| System monitoring | Planned as M34 (owner, 2026-12-02, [202–204](../features/milestones/M34-system-monitoring.md)): root alone (`system.view`) sees an Admin › System page: the process, host, database, storage and jobs; the services Ronne is configured to use, probed from Ronne over the network with no credentials and never a target from the request; and 7 days of per-minute history in the database, purged by retention. Never the Docker socket, never alerts. The public health endpoint stays as it is | Root needs to tell slow, full or stuck apart without running a collector; a socket is root on the host (156), so containers are seen as the services they serve; a short history in the database works on every install and replica, and OpenTelemetry (101) stays the way to keep more |
| Security scan | NVIDIA's SkillSpector (Apache-2.0) scans each submission revision of the types root picks (`skill` by default), and its findings show on the review page beside the risk flags (owner, 2026-10-28). It is advisory, never a gate (until 137, below: a gate only with root's threshold), and static by default (`--no-llm`). Its semantic (LLM) analysis runs only when the operator sets up a provider with `RONNE_SKILL_SCANNER_ENV_*` variables (the chosen provider's own variables only, passed on only to semantic scans) and root chooses it; the key never goes in the database or the web (until 136, below). Ronne never bundles it: the operator installs a pinned version and names its command in `RONNE_SKILL_SCANNER`, which can't be set from the web. Root only turns scanning on, picks types and chooses static or semantic (until 136). Each run gets a private copy of the files, no shell, an environment allowlist and a timeout. Docker installs can't run it yet (no Python in the image, no Docker socket) ([135](../features/security-ai/135-skill-scanner/SPEC.md)); planned in [156](../features/security-ai/156-scanner-container/SPEC.md) (owner, 2026-10-29): a scanner service container built on the server by compose, reached by Ronne through the proxy on internal networks it never shares with Ronne, by address and a scan key (the scanner ports refuse anything else), with no socket and no `.env` editing; the static service has no outbound network, a second one is for semantic scans; the installer asks. Root can also type the scanner's address in Admin › Settings › Security scan (owner, 2026-10-29, [156](../features/security-ai/156-scanner-container/SPEC.md) decision 7): any address, but Ronne first asks its `/health` without the scan key and accepts only the scan service's own answer or Ronne's proxy refusing for the key (then ready with it), and the scan key goes only to an address that answered like the proxy; an address or a command in the environment wins, and root's addresses are ignored then. A semantic address also gets the LLM provider's key in each scan, which the field says. The command and `RONNE_SKILL_SCANNER_HTTP_HOSTS` stay the operator's. Planned in [136](../features/security-ai/136-scanner-settings-in-web/SPEC.md) (owner, 2026-10-28): root will set the provider, model, endpoint, timeout and the API key in Admin › Settings › Security scan: the key write-only, encrypted at rest as identity providers' secrets are (AES-256-GCM under a key derived from `AUTH_SECRET`, re-keyed by `rotate-secret`), never shown, audited or logged; endpoints `https://` and not private or internal unless the operator allows the host. The command is still the operator's: root picks one from their `RONNE_SKILL_SCANNERS` list. Environment variables will still work and win. Planned in [137](../features/security-ai/137-scan-gate-and-panel/SPEC.md) (owner, 2026-10-28): root can set a threshold score in the tab, and a revision that scores at or above it can't be approved, nor one whose scan is waiting, failed or missing (it fails closed), except by root's override, with a reason, audited; with no threshold, the default, it stays advisory. Not on an owner's own submissions in their personal workspace, which they approve on send. Planned in [164](../features/workspaces/164-workspace-ai-consent/SPEC.md) (owner, 2026-11-01): a private or personal workspace's revisions go to semantic analysis only once its admins (or its owner) allow AI providers, 147's consent built first for the scan; otherwise they're scanned statically | Risk flags say what an item contains, not what it says or does; a scanner gives moderators evidence on prompt injection, exfiltration and obfuscation. It's alpha, heuristic and a large Python tree, so it stays outside the image and decides nothing (unless root sets a threshold, planned in 137); whoever sets a command can run anything on the server, so the command stays with the operator. Until 136, the endpoint and key do too (whoever sets an endpoint chooses where item content goes); 136 will move them to root, behind the `https://` and internal-address checks, with the key encrypted at rest. 137 will make it a gate only when root asks for one: a threshold, with a fail-closed rule so a broken scan isn't a way past it, and root's audited override for a false alarm |
| Toasts | The result of an action (saved, submitted, released) shows as a **toast**, bottom right from `sm` up and across the bottom above the bottom bars on a phone, announced to screen readers; errors stay until dismissed. Sonner (MIT) in its unstyled mode, behind our own `components/ui` wrapper, so it can be replaced. Form errors and anything that stays true on the page keep their inline notices (owner, 2026-10-29; planned, [138](../features/web-ui/138-toasts/SPEC.md)) | Fewer boxes pushing the page around; inline errors stay next to the field that caused them |
| Notifications | In-app only: a notification center (a bell with a count in a top bar over the content area, read and unread, kept per person) for what needs a person's attention, such as reviews, decisions, releases, requests and, for root, upgrades. Email and webhooks stay out (owner, 2026-10-29; planned, [139](../features/web-ui/139-notification-center/SPEC.md)) | Nothing to configure or deliver outside the instance |
| Upgrade check | The server checks once a day whether a newer Ronne release exists and tells root only, through the notification center, with how to upgrade for the way it was installed; root can turn it off, and an instance with no internet access says nothing (owner, 2026-10-29; [140](../features/install/140-upgrade-check/SPEC.md)) | Self-hosted instances fall behind on fixes without anyone noticing |
| Global search | One search over every item's content the reader can see (names, descriptions, keywords and files), from an index inside the server process: no new image, process or service (owner, 2026-10-29; planned, [142, 144](../features/milestones/M22-global-search.md)). Items are searched in the catalogue, with Best match first and every filter and sort kept, and the same search answers `GET /items?q=`, so `rmk search` and the MCP server rank alike. Each process builds its index once and then updates only the items that changed; words match as written or by their start, with no word forms in any language; drafts and submissions aren't searched. A file's words are searched in the listed version only, up to a cap per version the operator sets, and a match in a file shows its path and a snippet (144; `RONNE_SEARCH_CONTENTS=off` keeps to names, keywords and descriptions). The built-in engine is the default; root may point the search at OpenSearch, Elasticsearch or Solr instead in Admin › Settings › Search, one process updating that shared index, the built-in index or `LIKE` answering when it's down, and Ronne still checking every result ([205](../features/catalogue/205-search-engine-settings/SPEC.md)–[207](../features/catalogue/207-solr-search/SPEC.md); owner, 2026-12-02); a box on every page waits until it finds more than items, as a jump box (⌘K) over items, submissions and reviews, workspaces, pages and the Documentation's topics ([143](../features/catalogue/143-search-everywhere/SPEC.md), on hold; owner, 2026-12-02). Called global search, not federated: federation means linking instances (§14.1) | Works the same in Docker, the npm package and the bundles, on all three databases |
| MCP servers in items | A skill, agent or command references the instance's `mcp-server` items as dependencies, picked like any other; installing the item installs them through the renderers, secrets stay environment variables, and the item page and the Documentation say how to set each one up locally (owner, 2026-10-29; planned, [145](../features/cli-api/145-mcp-server-references/SPEC.md), [146](../features/cli-api/146-mcp-server-setup/SPEC.md)) | Teams already keep their MCP servers as items; using them should take no extra step |
| AI providers | Root sets up AI providers once, in Admin › Settings, with keys encrypted in the database (136's scheme), never in `.env`; the security scan and AI triage each pick one. A private or personal workspace's content goes to a provider only once its admins (or its owner) allow it, for the scan and triage alike; without it the scan runs static (owner, 2026-10-29; planned, [147](../features/security-ai/147-ai-providers/SPEC.md); the consent built first, for the scan, in [164](../features/workspaces/164-workspace-ai-consent/SPEC.md), owner 2026-11-01) | One place for credentials; no repeated settings |
| AI triage | When root turns it on, an AI provider reviews submissions and requested analyses for how to improve an item and for overlap with what exists, per workspace and across the instance; advisory only, never a gate. Root and workspace admins can add guidance (by item type or topic), which the security scan checks when it's on (owner, 2026-10-29; planned, [148–151](../features/milestones/M24-ai-providers-and-triage.md)) | An optimal catalogue without asking moderators to remember every item |
| Git export | Root links git repositories with encrypted credentials and the server pushes the chosen workspaces' released items to them as plugin marketplaces and plain files, so any tool that reads a git repository (Cursor, Codex, Claude Code and others) can use them; a private workspace goes out only when its admins (or root, audited) choose it (owner, 2026-10-29). Root picks the workspaces per repository, public ones too; at most one private workspace per repository, and only to a repository its host reports private; only reviewed versions are pushed; workspace admins don't link repositories (owner, 2026-11-23; planned, [152](../features/export-import/152-git-repositories/SPEC.md), [153](../features/plugin-feeds/153-git-push-feeds/SPEC.md), building on 078's feeds and `rmk feed build`) | Some tools take items only from a git repository |
| Import | Items from other marketplaces' git repositories (such as the ones skills.sh lists) come in as drafts with their source, commit and licence recorded, and go through review and the scan like any other; content without a licence on root's list is refused unless root records the permission the instance has (who, how, proof), which flags it and keeps it out of git pushes until root allows it; upstream changes come back as change proposals (owner, 2026-10-29; planned, [154](../features/export-import/154-import-from-marketplaces/SPEC.md), [155](../features/export-import/155-follow-upstream/SPEC.md)) | Reuse good public items without skipping the review boundary |
| Node.js versions | The target is the newest Active LTS (26 since 2026-11-20, [188](../features/platform/188-node-26-target/SPEC.md)); the minimum is the oldest LTS with security fixes, from `MIN_NODE` (22.14.0, [#315](../issues/315-node-22-14-minimum/SPEC.md)). CI tests each risk once: the target runs everything, the minimum runs `pnpm test:runtime` on exactly `MIN_NODE` (the code that runs on a person's Node.js), and the versions between get no job while the server's native modules are N-API (one binary for every version), which a repo-tools test checks along with every place that names the target. CI jobs are named by role, not version (owner, 2026-11-20) | Three versions × the full suite repeated work that can only differ at the ends of the range; the probe found the minimum is a version, not a line (better-sqlite3 crashes on 22.12 and 22.13, which lack N-API 10, and CI's newest 22.x never showed it) |
| Rate limits | Every limit the set-up app keeps (sign-in, provider sign-in, `rmk login --web`, SCIM, uploads, submits, usage, feedback, the gap between new backup codes) is counted in one `rate_limits` table, shared by every replica and kept across restarts: fixed windows and the same limits and answers as before, each attempt counted in one transaction that locks its rows in key order, keys stored as an HMAC under a key derived from `AUTH_SECRET` (never an email, an IP or an ID), expired rows deleted by the retention purge, and an attempt that can't be counted failing rather than passing. The setup code's limit (no database before setup) and Better Auth's limiter on its two read-only routes stay in memory (2026-11-21, [109](../features/operations/109-shared-rate-limits/SPEC.md)) | Limits counted per process are as many times looser as there are replicas, and a restart gave a guesser fresh attempts; Ronne needs nothing but its database (§9.4), and a keyed hash lets the counters match a key without holding personal data |
| Email | Built in 189: root sets up how email leaves the server on an Email tab of Admin › Settings, either SMTP (nodemailer, with presets) or the web API of Amazon SES, Mailgun, Postmark or Resend (plain `fetch` to fixed hosts, no vendor SDKs), all of it managed by root on the page and kept sealed in the database, never in files; only the operator's internal-relay list (`RONNE_MAIL_HOSTS`) stays on the server. TLS always, certificates always verified, plain SMTP only to a relay the operator lists in `RONNE_MAIL_HOSTS` and never with credentials, and an SMTP host that resolves to a private address refused unless listed. Credentials sealed in `instance_settings` like 136's. Every message is queued in the transaction of the change that causes it (a transactional outbox), its body sealed and deleted once sent, failed or dropped, sent at once and by a job every 30 seconds with retries, at least once, at most 10 an hour per address. A required Reply-To and an instance contact printed in every security notice; the test email goes only to the signed-in root. Security notices for password and two-factor changes can't be turned off. Email is for an account's safety and sign-in only, never for in-app notifications (owner, 2026-11-20, [189](../features/operations/189-outgoing-email/SPEC.md)) | Self-registration, a reset by email and verified email changes (190, 194, 197) need to reach an inbox, and NIST SP 800-63B-4 asks for a notice whenever a way to sign in changes; a transactional outbox can't lose a notice to a crash, and sealing and deleting bodies keeps codes out of the database and backups in clear |
| Self-registration | Built in 190 (owner, 2026-11-20): root turns on *People can create their own account* on Admin › Settings › Authentication, off on every instance, and only while email is set up with an instance contact (189) and anyone may sign in with a password (106). Root chooses *Any domain* or a list of domains matched exactly (`example.com` doesn't cover `eu.example.com`), throwaway domains blocked by default with *Any domain*, whether new accounts wait for a root's approval (30 days at most, then declined), the code lifetime (5 to 60 minutes, 15 by default, shared by every email code), an invisible proof of work (on by default, Altcha's design, no third-party CAPTCHA), and an optional terms link and version, accepted again on the web, at a person's next page, only when root asks (any acceptance since root asked counts). The account exists only once a 6-digit code sent to the address is right; the same answer and code page whether or not an account exists, its owner told by email instead; the code page bound to the browser that signed up, through an HttpOnly cookie, so a code seen over someone's shoulder can't finish the sign-up elsewhere; no sign-in after the code: the person signs in as everyone does. Codes are an HMAC under a key from `AUTH_SECRET`, used once, 5 tries, 60 seconds between sends and 3 an hour per address, and after 20 wrong codes for an address in a day none is sent or checked for it for a day (209, owner, 2026-12-06, at sign-up and email change together); a honeypot, a 3-second minimum and limits per IP and address (109) on top. Ships in the same release as 191's block list | Root can open an instance to the public without accounts that can't be traced to a real inbox, a list of who has an account for anyone to read, or bots filling the user list; nothing about the visitor leaves the server |
| Who may create accounts | Built in [191](../features/identity/191-account-creation-rules/SPEC.md) (owner, 2026-11-20, option C): an instance-wide block list of email domains, on a *Who may create accounts* panel of Admin › Settings › Authentication, applies to every way in (email sign-up and each identity provider) and always wins; then each way in keeps its own settings: *creates accounts* or not, *allowed domains* (a list, or any) and *needs approval* (190's mechanism). The rule, in order: blocked domain (and a throwaway domain, while that setting is on, for a way in with *Any domain*) → refused; creating off → refused; not on an allow list → refused; else created, waiting for approval when asked. Domains match exactly. It extends 106's Decisions 8 and 9: a new account is still a `user` in `global`, and link by email still holds only within a provider's listed domains, so it can't be on with *Any domain* (192's authority rule aside, once built: a social provider links by email only for the domains it owns, whatever its allowed domains). A provider's waiting account gets no groups until approved, and a provider can make accounts wait only while email is set up (owner, 2026-11-22). The rules govern new accounts only; root's own ways (setup, Create user, SCIM) aren't governed, and Create user warns for a blocked domain. Every account records the way it was made (`user.created_via`). 106's providers migrate with no change in behaviour | Root sees in one place every way an account can be created, and one list keeps a domain out everywhere, while each provider keeps the settings it needs; trusting a provider for any domain with link by email would let it claim every account, root's included |
