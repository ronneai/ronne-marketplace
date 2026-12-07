import type { Locale } from "@/server/domains/identity/models/locale";
/**
 * The Documentation's topics and their sections (feature 033). The Documentation is on the website
 * since 088 (`../ronne-web`, which has the same topics and section ids); inline helpers link into
 * it, so a test can check every link lands on a real section. Change both together.
 */
export const TOPICS = [
  {
    slug: "overview",
    title: "Overview",
    summary: "What Ronne AI Marketplace is, and the path of an item from draft to install.",
    sections: [
      { id: "what", title: "What Ronne AI Marketplace is" },
      { id: "path", title: "The path of an item" },
      { id: "getting-started", title: "Getting started on Home" },
    ],
  },
  {
    slug: "install",
    title: "Installing Ronne",
    summary:
      "Running an instance with Docker or Node, as a service, a domain with HTTPS, the first-run setup and root.",
    sections: [
      { id: "ai", title: "With an AI assistant" },
      { id: "docker", title: "With Docker" },
      { id: "database", title: "Choosing the database" },
      { id: "https", title: "A domain and HTTPS" },
      { id: "packages", title: "With apt or dnf" },
      { id: "node", title: "With Node.js" },
      { id: "service", title: "As a service" },
      { id: "windows", title: "Windows" },
      { id: "setup", title: "The setup" },
      { id: "root", title: "Root accounts" },
    ],
  },
  {
    slug: "update",
    title: "Updating Ronne",
    summary:
      "Updating a running instance: the command for each way of installing it, backing up first, and what happens at start.",
    sections: [
      { id: "upgrade", title: "Updating Ronne" },
      { id: "checking", title: "How Ronne tells you" },
    ],
  },
  {
    slug: "workspaces",
    title: "Workspaces",
    summary: "The level above scopes: who an instance's areas are for, and the global workspace.",
    sections: [
      { id: "what", title: "What a workspace is" },
      { id: "global", title: "The global workspace" },
      { id: "personal", title: "Your personal workspace" },
      { id: "current", title: "Working in one workspace" },
      { id: "visibility", title: "Public and private" },
      { id: "roles", title: "Members and roles" },
      { id: "joining", title: "Joining a workspace" },
      { id: "managing", title: "Creating and managing them" },
      { id: "moving", title: "Moving a scope" },
      { id: "pins", title: "Pinned items" },
    ],
  },
  {
    slug: "scopes",
    title: "Scopes",
    summary: "The part of every item's name that groups it, and how to organise them.",
    sections: [
      { id: "what", title: "What a scope is" },
      { id: "who", title: "Who creates and uses them" },
      { id: "names", title: "Naming rules" },
      { id: "organising", title: "Ways to organise them" },
      { id: "moving-items", title: "Moving an item to another scope" },
    ],
  },
  {
    slug: "items",
    title: "Items and types",
    summary:
      "The 11 kinds of item, what each is for, what an item is made of, and reading one before you install it.",
    sections: [
      { id: "types", title: "The types" },
      { id: "dependencies", title: "Dependencies" },
      { id: "canvas", title: "Composing on a canvas" },
      { id: "manifest", title: "ronne.yaml and the files" },
      { id: "contents", title: "Reading an item before you install it" },
      { id: "history", title: "An item's history" },
      { id: "search", title: "Searching" },
    ],
  },
  {
    slug: "review",
    title: "Submitting and review",
    summary: "From draft to approved: the statuses, the checks and what reviewers look at.",
    sections: [
      { id: "statuses", title: "Statuses" },
      { id: "withdraw", title: "Withdrawing: archive or delete" },
      { id: "checks", title: "The checks at submit" },
      { id: "many", title: "Submitting many at once" },
      { id: "dependencies", title: "Dependencies in review" },
      { id: "reviewing", title: "What reviewers look at" },
      { id: "imported", title: "Imported items" },
      { id: "decisions", title: "Decisions" },
      { id: "approve-many", title: "Approving many at once" },
      { id: "security-scan", title: "The security scan" },
    ],
  },
  {
    slug: "import",
    title: "Importing items",
    summary:
      "Bringing skills, agents and plugins in from git repositories and plugin marketplaces as drafts: where from, the licences that allow it, permission notes, and what's recorded.",
    sections: [
      { id: "sources", title: "What can be imported, and from where" },
      { id: "browse", title: "External sources" },
      { id: "licences", title: "Licences" },
      { id: "permission", title: "Permission notes" },
      { id: "provenance", title: "What's recorded" },
      { id: "review", title: "Review and the scan" },
    ],
  },
  {
    slug: "export",
    title: "Exporting your own items",
    summary:
      "Sending a skill, agent, command, rule or MCP server you wrote in one of your AI tools to the marketplace as a draft.",
    sections: [
      { id: "what", title: "What it's for" },
      { id: "reads", title: "What it reads, and what it never uploads" },
      { id: "scope", title: "Choosing the scope" },
      { id: "preview", title: "The preview" },
      { id: "descriptions", title: "Descriptions" },
      { id: "keeps", title: "What each type keeps and loses" },
      { id: "dependencies", title: "Dependencies" },
      { id: "next", title: "What arrives, and what to do next" },
      { id: "again", title: "Exporting again" },
      { id: "installed", title: "Items rmk installed" },
      { id: "proposals", title: "Proposing a change" },
      { id: "mcp", title: "From inside your AI tool" },
      { id: "options", title: "Options" },
    ],
  },
  {
    slug: "versions",
    title: "Versions and tags",
    summary: "Semantic versions, dist-tags, deprecating and yanking.",
    sections: [
      { id: "semver", title: "Versions" },
      { id: "bump", title: "Patch, minor or major" },
      { id: "tags", title: "Tags" },
      { id: "release-many", title: "Releasing many at once" },
      { id: "deprecate-yank", title: "Deprecate or yank" },
    ],
  },
  {
    slug: "changes",
    title: "Changing a published item",
    summary: "Change proposals, stale proposals and rebasing.",
    sections: [
      { id: "propose", title: "Proposing a change" },
      { id: "stale", title: "Stale proposals and rebase" },
      { id: "release", title: "Releasing a change" },
    ],
  },
  {
    slug: "roles",
    title: "Roles",
    summary: "What users, moderators, admins and root can do, and where.",
    sections: [
      { id: "roles", title: "The roles" },
      { id: "permissions", title: "Who can do what" },
    ],
  },
  {
    slug: "account",
    title: "Your account",
    summary:
      "How you sign in, with a password or your company's identity provider, two-factor sign-in, and the language of the screens.",
    sections: [
      { id: "signing-in", title: "Signing in" },
      { id: "signing-up", title: "Signing up" },
      { id: "forgot", title: "Forgot your password" },
      { id: "two-factor", title: "Two-factor sign-in" },
      { id: "sign-in-methods", title: "Sign-in methods" },
      { id: "email", title: "Your email" },
      { id: "language", title: "Language" },
    ],
  },
  {
    slug: "notifications",
    title: "Notifications",
    summary:
      "What the bell tells you: what notifies you, the list behind the bell and the Notifications page, how long they are kept, and what is not sent.",
    sections: [
      { id: "what", title: "What notifies you" },
      { id: "reading", title: "The bell and the page" },
      { id: "kept", title: "How long they are kept" },
      { id: "not-email", title: "In the app only" },
    ],
  },
  {
    slug: "admin",
    title: "Users",
    summary:
      "For roots: finding users, creating accounts, and everything on a user's page. Workspaces are managed from their own pages.",
    sections: [{ id: "users", title: "Users" }],
  },
  {
    slug: "settings",
    title: "Settings",
    summary:
      "Root's settings for the instance, in twelve tabs: usage reporting, the plugin feeds, how people sign in, how email leaves the server, git repositories, imports, how long personal data is kept, the notice, the security scan, the search engine, updates, and languages.",
    sections: [
      { id: "settings", title: "Settings" },
      { id: "imports", title: "Imports" },
      { id: "search", title: "Search engine" },
      { id: "languages", title: "Languages" },
    ],
  },
  {
    slug: "email",
    title: "Email",
    summary:
      "How Ronne sends email: the Email tab and its transports, each provider's least-privilege credentials, the From domain's SPF, DKIM and DMARC, the operator's internal relays, the security notices people get, and what to do when email fails.",
    sections: [
      { id: "setup", title: "Set up email" },
      { id: "providers", title: "Provider guides" },
      { id: "domain", title: "Your sending domain" },
      { id: "relays", title: "Internal relays" },
      { id: "notices", title: "Security notices" },
      { id: "troubleshooting", title: "When email fails" },
    ],
  },
  {
    slug: "git-repositories",
    title: "Git repositories",
    summary:
      "The git repositories root links to the instance: adding one, the token each host needs, the addresses Ronne may reach, the visibility it reads from the host, and what Test connection's answers mean.",
    sections: [
      { id: "git-repositories", title: "What they're for" },
      { id: "add", title: "Adding a repository" },
      { id: "tokens", title: "Which token to make" },
      { id: "network", title: "Allowed addresses" },
      { id: "visibility", title: "Private or public" },
      { id: "troubleshooting", title: "When the connection fails" },
    ],
  },
  {
    slug: "security-scan",
    title: "Security scan",
    summary:
      "Scanning each submission with NVIDIA's SkillSpector: adding the scanner container or installing the scanner, connecting it to Ronne, setting up the scan in Settings, semantic analysis with an LLM, and what to do when a scan fails.",
    sections: [
      { id: "security-scan", title: "Security scan" },
      { id: "container", title: "The scanner container" },
      { id: "install", title: "Install SkillSpector" },
      { id: "connect", title: "Connect it to Ronne" },
      { id: "settings", title: "Set up the scan" },
      { id: "semantic", title: "Semantic analysis" },
      { id: "gate", title: "Blocking approval" },
      { id: "try-it", title: "Try it" },
      { id: "troubleshooting", title: "When a scan fails" },
    ],
  },
  {
    slug: "notice",
    title: "Notice",
    summary:
      "One message root shows under the header of every page people see once signed in, such as a maintenance window: what it may hold, its tone, and when it shows again after someone closes it.",
    sections: [{ id: "notice", title: "Notice" }],
  },
  {
    slug: "start-here",
    title: "Start here",
    summary:
      "The shelf on everyone's Home that root fills with the items to try first on this instance.",
    sections: [{ id: "pins", title: "Start here" }],
  },
  {
    slug: "feedback",
    title: "Feedback",
    summary:
      "Root's inbox for what people send with Send feedback: reading it, marking it handled, deleting it, and how long it is kept.",
    sections: [{ id: "feedback", title: "Feedback" }],
  },
  {
    slug: "audit",
    title: "Audit log",
    summary:
      "Who did what, and when: what the audit log records, how to filter and sort it, and how to share exactly what you see.",
    sections: [{ id: "audit", title: "Audit log" }],
  },
  {
    slug: "authentication",
    title: "Identity providers",
    summary:
      "Signing in with your company's identity provider: how it fits together, adding and testing a provider, and giving workspace roles from its groups.",
    sections: [
      { id: "overview", title: "How it fits together" },
      { id: "self-registration", title: "Self-registration" },
      { id: "account-rules", title: "Who may create accounts" },
      { id: "providers", title: "Adding a provider" },
      { id: "groups", title: "Groups and workspace roles" },
      { id: "tokens", title: "Access tokens policy" },
    ],
  },
  {
    slug: "provider-guides",
    title: "Provider guides",
    summary:
      "The steps at each identity provider the presets cover: Google Workspace, Microsoft Entra ID, Okta, Keycloak, authentik, Auth0, Google and LinkedIn, and any other OpenID Connect provider.",
    sections: [
      { id: "google", title: "Google Workspace" },
      { id: "entra", title: "Microsoft Entra ID" },
      { id: "okta", title: "Okta" },
      { id: "keycloak", title: "Keycloak" },
      { id: "authentik", title: "authentik" },
      { id: "auth0", title: "Auth0" },
      { id: "google-account", title: "Google" },
      { id: "linkedin", title: "LinkedIn" },
      { id: "other-oidc", title: "Other OpenID Connect" },
    ],
  },
  {
    slug: "scim",
    title: "Provisioning with SCIM",
    summary:
      "The identity provider creates, updates and deprovisions accounts and keeps workspace roles in step with its groups: what to check first, the token, the steps at each provider, and the endpoints Ronne serves.",
    sections: [
      { id: "scim", title: "Provisioning with SCIM" },
      { id: "scim-before", title: "Before you turn it on" },
      { id: "scim-token", title: "Turning it on, and the token" },
      { id: "scim-accounts", title: "What the provider does to accounts" },
      { id: "scim-groups", title: "SCIM groups and workspace roles" },
      { id: "scim-entra", title: "Microsoft Entra ID" },
      { id: "scim-okta", title: "Okta" },
      { id: "scim-authentik", title: "authentik" },
      { id: "scim-keycloak", title: "Keycloak" },
      { id: "scim-auth0", title: "Auth0" },
      { id: "scim-other", title: "Other providers" },
      { id: "scim-endpoints", title: "SCIM endpoints" },
    ],
  },
  {
    slug: "password-sign-in",
    title: "Password sign-in and lockout",
    summary:
      "Who may still sign in with a password once a provider is on, and how root gets back in when a provider breaks or can't be trusted.",
    sections: [
      { id: "password-policy", title: "Password sign-in" },
      { id: "lockout", title: "Lockout and broken providers" },
    ],
  },
  {
    slug: "security",
    title: "Security",
    summary:
      "What an instance defends against, where its secrets are, and what it leaves to the disk and the database.",
    sections: [
      { id: "security", title: "Security" },
      { id: "encryption", title: "Encryption at rest" },
    ],
  },
  {
    slug: "incidents",
    title: "Incidents",
    summary: "The commands made for an incident, and what to do with them.",
    sections: [{ id: "incidents", title: "Incidents" }],
  },
  {
    slug: "backups",
    title: "Backups",
    summary: "Backing an instance up, and restoring it from a backup.",
    sections: [
      { id: "backup", title: "Backups" },
      { id: "restore", title: "Restoring" },
    ],
  },
  {
    slug: "logs",
    title: "Logs",
    summary: "What the server writes, as JSON, and where to read it.",
    sections: [{ id: "logs", title: "Logs" }],
  },
  {
    slug: "monitoring",
    title: "Monitoring",
    summary: "The traces and metrics an instance can send to a collector.",
    sections: [
      { id: "monitoring", title: "Monitoring" },
      { id: "system-page", title: "The System page" },
    ],
  },
  {
    slug: "privacy",
    title: "Privacy",
    summary:
      "What an instance keeps about people, for how long, how it's purged, and what it sends out.",
    sections: [
      { id: "retention", title: "Retention" },
      { id: "erase", title: "Erase an account" },
      { id: "your-data", title: "Your data" },
      { id: "outbound", title: "What Ronne sends out" },
    ],
  },
  {
    slug: "rmk",
    title: "Installing with rmk",
    summary: "How items get into your AI tools, and how to keep them current.",
    sections: [
      { id: "what", title: "What rmk does" },
      { id: "getting", title: "Getting rmk" },
      { id: "login", title: "Logging in" },
      { id: "web", title: "Signing in with the browser" },
      { id: "installing", title: "Installing" },
      { id: "updating", title: "Keeping items up to date" },
      { id: "files", title: "The files it writes" },
      { id: "edits", title: "Your own edits" },
      { id: "tokens", title: "Tokens and the API" },
      { id: "tools", title: "Your AI tools" },
      { id: "mcp", title: "From inside your AI tool" },
      { id: "plugins", title: "As plugins" },
      { id: "telemetry", title: "Usage reporting" },
      { id: "newsletter", title: "Ronne AI's newsletter" },
    ],
  },
  {
    slug: "plugins",
    title: "Plugin marketplaces",
    summary:
      "Installing released items as plugins: in Claude Code from this website, in the other AI tools from a git mirror.",
    sections: [
      { id: "what", title: "What it is" },
      { id: "claude-code", title: "Claude Code" },
      { id: "tokens", title: "Tokens" },
      { id: "mirror", title: "The other AI tools (git mirror)" },
      { id: "keeping", title: "Keeping the mirror current" },
      { id: "large", title: "Large marketplaces" },
      { id: "which", title: "Plugins or rmk" },
    ],
  },
  {
    slug: "mcp",
    title: "Registry MCP server",
    summary: "Search and install items by asking your AI tool, with a plan you see first.",
    sections: [
      { id: "what", title: "What it does" },
      { id: "setup", title: "Setting it up" },
      { id: "tools", title: "The tools" },
      { id: "plans", title: "Plans" },
      { id: "access", title: "What it can reach" },
    ],
  },
  {
    slug: "usage",
    title: "Usage data",
    summary: "What rmk reports about the items it installed, who decides, and how to stop it.",
    sections: [
      { id: "what", title: "What it's for" },
      { id: "policy", title: "Who decides" },
      { id: "sent", title: "What is sent" },
      { id: "never", title: "What is never sent" },
      { id: "switch", title: "Turning it off" },
      { id: "tools", title: "What each AI tool reports" },
      { id: "instance", title: "What the instance keeps" },
      { id: "reading", title: "Reading the numbers" },
    ],
  },
  {
    slug: "claude-code",
    title: "Claude Code",
    summary: "Where rmk puts each type of item for Claude Code, and what to know.",
    sections: [
      { id: "paths", title: "Where each type goes" },
      { id: "notes", title: "Good to know" },
      { id: "plugins", title: "Plugins" },
    ],
  },
  {
    slug: "codex",
    title: "Codex",
    summary: "Where rmk puts each type of item for Codex, and what Codex asks of you first.",
    sections: [
      { id: "paths", title: "Where each type goes" },
      { id: "trust", title: "Trust and hook review" },
      { id: "notes", title: "Good to know" },
      { id: "plugins", title: "Plugins" },
    ],
  },
  {
    slug: "cursor",
    title: "Cursor",
    summary: "Where rmk puts each type of item for Cursor, and how it works with Claude Code.",
    sections: [
      { id: "paths", title: "Where each type goes" },
      { id: "with-claude-code", title: "With Claude Code" },
      { id: "notes", title: "Good to know" },
      { id: "plugins", title: "Plugins" },
    ],
  },
  {
    slug: "copilot",
    title: "GitHub Copilot",
    summary:
      "Where rmk puts each type of item for GitHub Copilot, which part of Copilot reads it, and how it works with Claude Code and Codex.",
    sections: [
      { id: "paths", title: "Where each type goes" },
      { id: "surfaces", title: "Which part of Copilot reads what" },
      { id: "with-other-tools", title: "With Claude Code and Codex" },
      { id: "notes", title: "Good to know" },
      { id: "plugins", title: "Plugins" },
    ],
  },
  {
    slug: "antigravity",
    title: "Antigravity",
    summary:
      "Where rmk puts each type of item for Antigravity, and how it works with Codex and Gemini CLI.",
    sections: [
      { id: "paths", title: "Where each type goes" },
      { id: "with-other-tools", title: "With Codex and Gemini CLI" },
      { id: "notes", title: "Good to know" },
      { id: "plugins", title: "Plugins" },
    ],
  },
  {
    slug: "gemini",
    title: "Gemini CLI",
    summary:
      "Where rmk puts each type of item for Gemini CLI, and what its trusted folders and hook review mean for them.",
    sections: [
      { id: "paths", title: "Where each type goes" },
      { id: "trust", title: "Trusted folders and hooks" },
      { id: "notes", title: "Good to know" },
      { id: "plugins", title: "Extensions" },
    ],
  },
] as const;

export type Topic = (typeof TOPICS)[number];
export type TopicSlug = Topic["slug"];
export type SectionOf<T extends TopicSlug> = Extract<Topic, { slug: T }>["sections"][number]["id"];

/** How the Documentation's menu groups the topics, in order (owner's request, 2026-09-28). */
export const TOPIC_GROUPS: { label: string; topics: readonly TopicSlug[] }[] = [
  {
    label: "Getting started",
    topics: ["overview", "install", "update", "roles", "account", "notifications"],
  },
  {
    label: "Authentication",
    topics: ["authentication", "provider-guides", "scim", "password-sign-in"],
  },
  {
    label: "Administration",
    topics: [
      "admin",
      "settings",
      "email",
      "git-repositories",
      "security-scan",
      "notice",
      "start-here",
      "feedback",
      "audit",
    ],
  },
  {
    label: "Installing items",
    topics: [
      "rmk",
      "plugins",
      "mcp",
      "usage",
      "claude-code",
      "codex",
      "cursor",
      "copilot",
      "antigravity",
      "gemini",
    ],
  },
  { label: "Organising", topics: ["workspaces", "scopes", "items"] },
  { label: "Publishing", topics: ["import", "export", "review", "versions", "changes"] },
  {
    label: "Running Ronne",
    topics: ["security", "incidents", "backups", "logs", "monitoring", "privacy"],
  },
];

export const topicOf = (slug: string): Topic | undefined => TOPICS.find((t) => t.slug === slug);

/** The website's address, which the Documentation is under. */
const SITE = "https://www.ronne.ai";

/**
 * The Documentation on the website (088), as links are written: with no language in it. Each link
 * is shown in the person's language by `localizedDocsHref`, where it is drawn.
 */
export const DOCS_URL = `${SITE}/marketplace/docs`;

/**
 * A Documentation address in a language (feature 129): the website keeps each language under its
 * own prefix (`/pt/marketplace/docs/…`), and sends an address without one to the browser's. A
 * link that isn't the Documentation (or only starts like it) is left as it is.
 */
export const localizedDocsHref = (href: string, locale: Locale): string => {
  const rest = href.slice(DOCS_URL.length);
  const isDocs =
    href.startsWith(DOCS_URL) &&
    (rest === "" || rest[0] === "/" || rest[0] === "#" || rest[0] === "?");
  return isDocs ? `${SITE}/${locale}/marketplace/docs${rest}` : href;
};

/** A topic's page on the website, or one of its sections. The overview is the Documentation itself. */
export const docsHref = <T extends TopicSlug>(topic: T, section?: SectionOf<T>) =>
  `${topic === "overview" ? DOCS_URL : `${DOCS_URL}/${topic}`}${section ? `#${section}` : ""}`;
