import { DOCS_URL } from "@/components/help/topics";
import {
  can,
  canInSomeShared,
  type Permission,
  WORKSPACE_PERMISSIONS,
  type WorkspacePermission,
} from "@/server/domains/identity/models/permissions";
import type { Memberships } from "@/server/domains/identity/models/user";

export type ShellUser = {
  name: string;
  email: string;
  role: "root" | "user";
  workspaces?: Memberships;
  /** Their personal workspace (114): owning it puts nothing in the nav. */
  personal?: string | null;
};

/** A workspace in the switcher (119): one the user is a member of, opened by its name. */
export type ShellWorkspace = {
  name: string;
  role: "admin" | "moderator" | "user";
  personal: boolean;
};

/** The sidebar's groups (119), in order; Admin, root's pages, after Tools (166). */
export const NAV_GROUPS = [
  { id: "discover" },
  { id: "governance" },
  { id: "tools" },
  { id: "admin" },
] as const;

export type NavGroup = (typeof NAV_GROUPS)[number]["id"];

/** The icon names the sidebar knows (119): strings, since nav items cross to client components. */
export type NavIcon =
  | "home"
  | "catalogue"
  | "workspaces"
  | "requests"
  | "reviews"
  | "submissions"
  | "users"
  | "audit"
  | "settings"
  | "docs"
  | "feedback"
  | "inbox"
  | "system"
  | "propose"
  | "sources";

/** An item shows when it needs no permission, or the user holds it (the one permission map, 008). */
export type NavItem = {
  href: string;
  /** Its words, `shell.nav.<key>` in the message files (feature 129); also the icon's name. */
  key: NavIcon;
  /** The sidebar's group it's under (119). */
  group: NavGroup;
  /** Its icon, the only thing shown when the sidebar is folded (119). */
  icon: NavIcon;
  permission?: Permission;
  /** The item is current on every path under this one (or these), for example "/admin/users". */
  section?: string | string[];
  /**
   * Also current under paths like this, `*` standing for one segment: a workspace's item pages are
   * the catalogue's (118). A string, since nav items are passed to client components.
   */
  pattern?: string;
  /** Another site, opened in a new tab: Documentation, on the website (088). */
  external?: true;
  /** Never current under these, `*` standing for one segment: other items' pages in its section. */
  not?: string[];
  /** Shown only while its count is above 0: Requests (094), for moderators of a quiet workspace. */
  onlyWithCount?: true;
  /** Shown only when the shell says so: Sources (201), while imports are on and the person may import. */
  onlyWhen?: NavShown;
};

/** What the shell decides beyond permissions (201): `sources`, imports on and the person allowed. */
export type NavShown = "sources";

/**
 * The navigation, in the sidebar from `lg` and in the Menu below (119). Only pages that exist are
 * listed (feature 032). Catalogue (018) is current on item pages too. Root's Admin pages are
 * links of their own (owner, 2026-10-11), in a group of their own after Tools since 166
 * (owner, 2026-11-01): Governance & reviews keeps Reviews and Submissions; Requests stays in
 * Discover. Documentation opens the website in a new tab (088). Access tokens are a tab of Account (162), not a link of their own.
 */
export const NAV: NavItem[] = [
  { href: "/", key: "home", group: "discover", icon: "home" },
  {
    href: "/catalogue",
    key: "catalogue",
    group: "discover",
    icon: "catalogue",
    section: ["/catalogue", "/items"],
    pattern: "/workspaces/*/items",
  },
  // Every signed-in user's workspaces and joining (094). Current on a workspace's page too (115),
  // but not on Requests or a workspace's items, other items' pages.
  {
    href: "/workspaces",
    key: "workspaces",
    group: "discover",
    icon: "workspaces",
    section: "/workspaces",
    not: ["/workspaces/requests", "/workspaces/*/items"],
  },
  // Requests to join the workspaces they moderate (094) and scope moves (115), only while some wait.
  {
    href: "/workspaces/requests",
    key: "requests",
    group: "discover",
    icon: "requests",
    permission: "access_requests.answer",
    section: "/workspaces/requests",
    onlyWithCount: true,
  },
  {
    href: "/reviews",
    key: "reviews",
    group: "governance",
    icon: "reviews",
    permission: "submissions.review",
    section: "/reviews",
  },
  {
    href: "/submissions",
    key: "submissions",
    group: "governance",
    icon: "submissions",
    permission: "submissions.create",
    section: "/submissions",
  },
  // Root's read repositories and what they hold (201), for whom *Who may import* allows.
  {
    href: "/sources",
    key: "sources",
    group: "governance",
    icon: "sources",
    section: "/sources",
    onlyWhen: "sources",
  },
  { href: DOCS_URL, key: "docs", group: "tools", icon: "docs", external: true },
  // Anyone signed in (127): a dialog in the sidebar, the /feedback page on a phone and without JS.
  { href: "/feedback", key: "feedback", group: "tools", icon: "feedback", section: "/feedback" },
  // Root's alone (115): a workspace's admins manage it from its page under Workspaces.
  {
    href: "/admin/users",
    key: "users",
    group: "admin",
    icon: "users",
    permission: "users.view",
    section: "/admin/users",
  },
  {
    href: "/admin/audit",
    key: "audit",
    group: "admin",
    icon: "audit",
    permission: "audit.read",
    section: "/admin/audit",
  },
  {
    href: "/admin/settings",
    key: "settings",
    group: "admin",
    icon: "settings",
    permission: "users.view",
    section: "/admin/settings",
  },
  // What people sent (127), root's alone, with how many are new beside it like Reviews.
  {
    href: "/admin/feedback",
    key: "inbox",
    group: "admin",
    icon: "inbox",
    permission: "feedback.manage",
    section: "/admin/feedback",
  },
  // How the instance is doing (202), root's alone; also a link in the top bar.
  {
    href: "/admin/system",
    key: "system",
    group: "admin",
    icon: "system",
    permission: "system.view",
    section: "/admin/system",
  },
];

/** + Propose item, above the groups (119): a new item, for those who can submit. */
export const PROPOSE: NavItem = {
  href: "/submissions/new",
  key: "propose",
  group: "governance",
  icon: "propose",
  permission: "submissions.create",
};

const allowed = (user: ShellUser, item: NavItem) =>
  // A workspace permission shows the item when the user holds it in any shared workspace (091,
  // 114): their own personal workspace doesn't count.
  !item.permission ||
  (item.permission in WORKSPACE_PERMISSIONS
    ? canInSomeShared(user, item.permission as WorkspacePermission)
    : can(user, item.permission as Exclude<Permission, WorkspacePermission>));

/** Whether the user gets the System link in the top bar (202): root, who holds `system.view`. */
export const canViewSystem = (user: ShellUser | null): boolean =>
  !!user && can(user, "system.view");

/** Whether the user gets + Propose item. */
export const canPropose = (user: ShellUser | null): boolean => !!user && allowed(user, PROPOSE);

/** The groups that have an item, each with its items, in order: a heading shows only with links. */
export const groupNav = (items: NavItem[]) =>
  NAV_GROUPS.map((group) => ({
    ...group,
    items: items.filter((item) => item.group === group.id),
  })).filter((group) => group.items.length > 0);

export const navFor = (
  user: ShellUser | null,
  counts: Record<string, number> = {},
  shown: Partial<Record<NavShown, boolean>> = {},
): NavItem[] => {
  if (!user) return [];
  return NAV.filter(
    (item) =>
      (!item.onlyWithCount || (counts[item.href] ?? 0) > 0) &&
      (!item.onlyWhen || shown[item.onlyWhen] === true) &&
      allowed(user, item),
  );
};

/** Whether `path` is `pattern` or under it, each `*` matching one segment. */
const under = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const have = path.split("/");
  return have.length >= want.length && want.every((part, i) => part === "*" || part === have[i]);
};

export const isCurrent = (item: NavItem, path: string): boolean =>
  !(item.not ?? []).some((pattern) => under(pattern, path)) &&
  ((item.pattern !== undefined && under(item.pattern, path)) ||
    (item.section
      ? [item.section].flat().some((section) => path === section || path.startsWith(`${section}/`))
      : item.href === path));
