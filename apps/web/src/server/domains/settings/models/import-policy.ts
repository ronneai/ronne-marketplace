import { can, type Subject } from "../../identity/models/permissions";
import {
  DEFAULT_IMPORT_LICENCES,
  isNotALicence,
  spdxSpelling,
} from "../../imports/licences/catalogue";

/**
 * Admin › Settings › Imports (154), rows of `instance_settings`. A key that isn't there reads as
 * its default, so every instance starts with imports off and nothing is written until root saves.
 * A stored value that can't be read fails closed: no hosts, no licences, root only, no
 * permission notes, imports off.
 */
export const IMPORT_KEYS = {
  enabled: "imports_enabled",
  /** `creators`, `moderators` or `root`. */
  who: "imports_who",
  /** JSON: the hosts imports may fetch from. */
  hosts: "imports_hosts",
  /** JSON: the SPDX ids of the licences that allow reuse. */
  licences: "imports_licenses",
  permissionNotes: "imports_permission_notes",
} as const;

/**
 * Who may import: everyone who may create drafts in the scope's workspace, its moderators and
 * admins, or root only.
 */
export type ImportWho = "creators" | "moderators" | "root";

export type ImportPolicy = {
  enabled: boolean;
  who: ImportWho;
  /** Hosts as typed and checked (`github.com`, `git.acme.internal:8443`), lower case, once each. */
  hosts: string[];
  /** SPDX ids, as the catalogue spells them when it knows them. */
  licences: string[];
  /** Root may record a permission for an item without a licence on the list (decision 3). */
  permissionNotes: boolean;
};

/** Off; everyone who may create drafts; GitHub and GitLab; the nine reusable licences; notes on. */
export const DEFAULT_IMPORT_POLICY: ImportPolicy = {
  enabled: false,
  who: "creators",
  hosts: ["github.com", "gitlab.com"],
  licences: [...DEFAULT_IMPORT_LICENCES],
  permissionNotes: true,
};

export const IMPORT_MAX_HOSTS = 100;
export const IMPORT_MAX_LICENCES = 100;
/**
 * The lists' lengths in all, so the audit event that holds them before and after stays well
 * under its 32 KB.
 */
export const IMPORT_MAX_HOSTS_LENGTH = 4000;
export const IMPORT_MAX_LICENCES_LENGTH = 3000;

const WHO: readonly ImportWho[] = ["creators", "moderators", "root"];

const flag = (value: string | null | undefined, fallback: boolean): boolean =>
  value === "on" ? true : value === "off" ? false : fallback;

/** A stored JSON list of strings; nothing stored is the default, anything unreadable is empty. */
const listFrom = (value: string | null | undefined, fallback: readonly string[]): string[] => {
  if (value === null || value === undefined) return [...fallback];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed))
      return parsed.filter((entry): entry is string => typeof entry === "string" && entry !== "");
  } catch {
    // Unreadable: closed, below.
  }
  return [];
};

const isDigits = (text: string): boolean =>
  text !== "" && [...text].every((c) => c >= "0" && c <= "9");

/** One label of a host's name: letters, digits and hyphens, not at either end, 1 to 63. */
const isLabel = (label: string): boolean =>
  label.length >= 1 &&
  label.length <= 63 &&
  !label.startsWith("-") &&
  !label.endsWith("-") &&
  [...label].every((c) => (c >= "a" && c <= "z") || isDigits(c) || c === "-");

/**
 * A host imports may fetch from, as root types it: a name (`github.com`, or a company's own
 * single-label `gitea`), or an IPv4 address, with an optional port; lower case, no scheme, path,
 * user or wildcard. Decision 5: the list decides, so an internal host is allowed once it's listed.
 * Null when it isn't one.
 */
export const parseImportHost = (typed: string): string | null => {
  const host = typed.trim().toLowerCase();
  if (host === "" || host.length > 260) return null;
  const colon = host.lastIndexOf(":");
  const name = colon < 0 ? host : host.slice(0, colon);
  if (colon >= 0) {
    const port = host.slice(colon + 1);
    // No leading zero: `:0443` would be stored apart from `:443` and read as it by a URL parser.
    if (!isDigits(port) || port.startsWith("0") || Number(port) > 65535) return null;
  }
  if (name.length > 253) return null;
  const labels = name.split(".");
  if (labels.every(isDigits))
    // No leading zero either: a URL parser reads `010.0.0.1` as octal, 8.0.0.1.
    return labels.length === 4 &&
      labels.every((l) => l.length <= 3 && Number(l) <= 255 && (l === "0" || !l.startsWith("0")))
      ? host
      : null;
  // The last label of a name is never all digits (`1.2.3` is no host).
  if (!labels.every(isLabel) || isDigits(labels[labels.length - 1] ?? "")) return null;
  return host;
};

/** Root's hosts, one a line or separated by commas or spaces; the first bad one is named. */
export const parseImportHosts = (
  text: string,
): { hosts: string[] } | { invalid: string } | { tooMany: true } => {
  const typed = text
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  if (typed.length > IMPORT_MAX_HOSTS) return { tooMany: true };
  const hosts: string[] = [];
  for (const entry of typed) {
    const host = parseImportHost(entry);
    if (host === null) return { invalid: entry };
    if (!hosts.includes(host)) hosts.push(host);
  }
  if (hosts.join("").length > IMPORT_MAX_HOSTS_LENGTH) return { tooMany: true };
  return { hosts };
};

const OPERATORS = new Set(["and", "or", "with"]);

/**
 * A licence's SPDX id: letters, digits, `.`, `-` and `+`, starting with a letter or digit, with a
 * letter in it, at most 100. Never an expression's word (`AND`, `OR`, `WITH`), SPDX's `NONE` or
 * `NOASSERTION`, an exception (`LLVM-exception`, `Linux-syscall-note`), which grants more under a
 * licence but isn't one, nor a bare `DocumentRef-…` (catalogue.ts `isNotALicence`).
 */
const isSpdxId = (id: string): boolean =>
  id.length >= 1 &&
  id.length <= 100 &&
  [...id].every(
    (c) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || isDigits(c) || ".-+".includes(c),
  ) &&
  !".-+".includes(id[0] ?? ".") &&
  // A `+` ("or later") only once, at the end, as SPDX writes it.
  !id.slice(0, -1).includes("+") &&
  [...id].some((c) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z")) &&
  !OPERATORS.has(id.toLowerCase()) &&
  !isNotALicence(id);

/**
 * The licences root picked or typed, each in SPDX's spelling (`mit` → `MIT`, `gpl-3.0-or-later` →
 * `GPL-3.0-or-later`) or as typed when the catalogue doesn't know it, once each; the first that
 * isn't a licence's SPDX id is named.
 */
export const parseImportLicences = (
  ids: readonly string[],
): { licences: string[] } | { invalid: string } | { tooMany: true } => {
  const typed = ids.map((id) => id.trim()).filter((id) => id !== "");
  if (typed.length > IMPORT_MAX_LICENCES) return { tooMany: true };
  const licences: string[] = [];
  for (const id of typed) {
    if (!isSpdxId(id)) return { invalid: id };
    // As SPDX spells the form root chose: `gpl-3.0+` stays `GPL-3.0+`, never narrowed to `-only`
    // (the list counts the forms as one entry when it's read, 154's expression.ts).
    const spelled = spdxSpelling(id);
    if (!licences.includes(spelled)) licences.push(spelled);
  }
  if (licences.join("").length > IMPORT_MAX_LICENCES_LENGTH) return { tooMany: true };
  return { licences };
};

/** The policy from the stored strings; anything absent is its default, anything unreadable closed. */
export const importPolicyFromRows = (
  rows: Partial<Record<keyof typeof IMPORT_KEYS, string | null>>,
): ImportPolicy => {
  const who = rows.who;
  return {
    enabled: flag(rows.enabled, DEFAULT_IMPORT_POLICY.enabled),
    who:
      who === null || who === undefined
        ? DEFAULT_IMPORT_POLICY.who
        : WHO.includes(who as ImportWho)
          ? (who as ImportWho)
          : "root",
    hosts: listFrom(rows.hosts, DEFAULT_IMPORT_POLICY.hosts)
      .map(parseImportHost)
      .filter((host): host is string => host !== null),
    licences: listFrom(rows.licences, DEFAULT_IMPORT_POLICY.licences).filter(isSpdxId),
    // Nothing stored is the default, on; anything stored but unreadable is off (closed).
    permissionNotes:
      rows.permissionNotes === null || rows.permissionNotes === undefined
        ? DEFAULT_IMPORT_POLICY.permissionNotes
        : rows.permissionNotes === "on",
  };
};

/** The policy as stored: one string per key. */
export const importPolicyRows = (policy: ImportPolicy): Record<string, string> => ({
  [IMPORT_KEYS.enabled]: policy.enabled ? "on" : "off",
  [IMPORT_KEYS.who]: policy.who,
  [IMPORT_KEYS.hosts]: JSON.stringify(policy.hosts),
  [IMPORT_KEYS.licences]: JSON.stringify(policy.licences),
  [IMPORT_KEYS.permissionNotes]: policy.permissionNotes ? "on" : "off",
});

/**
 * Whether someone may import into a scope of a workspace: imports on, and by `who` — creating
 * drafts there, moderating there (moderators and admins), or being root. Root always may while
 * imports are on.
 */
export const mayImportInto = (
  policy: ImportPolicy,
  user: Subject | null,
  workspaceId: string,
): boolean => {
  if (!policy.enabled || user === null) return false;
  if (user.role === "root") return true;
  if (policy.who === "root") return false;
  return can(
    user,
    policy.who === "moderators" ? "submissions.review" : "submissions.create",
    workspaceId,
  );
};
