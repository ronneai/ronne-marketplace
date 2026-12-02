import { ForbiddenError } from "../exceptions/errors";
import type { Memberships, Role, WorkspaceRole } from "./user";

/**
 * Permissions held instance-wide, by `user.role` (MVP §2's matrix). Root holds them all.
 */
export const INSTANCE_PERMISSIONS = {
  /** Own password and own access tokens. */
  "account.manage_own": ["user", "root"],
  "users.view": ["root"],
  /** Create users, change roles, disable, enable and reset passwords. */
  "users.manage": ["root"],
  /** Read the audit log (named `audit.view` until 166); the auditor role joins in M29 (169). */
  "audit.read": ["root"],
  /** Create workspaces, edit their descriptions and delete empty ones (feature 090). */
  "workspaces.manage": ["root"],
  /** Create scopes and edit their descriptions (feature 010). */
  "scopes.manage": ["root"],
  /** Approve your own submission, with a required reason; audited as an override (MVP §2, 014, 163). */
  "submissions.override": ["root"],
  /** Instance settings, such as the usage policy (feature 046). */
  "settings.manage": ["root"],
  /** Pin items to the instance's "Start here" shelf on Home (feature 125). */
  "pins.manage_global": ["root"],
  /** Read the feedback people send, mark it handled and delete it (feature 127). Sending is `account.manage_own`. */
  "feedback.manage": ["root"],
  /** Admin › System: the instance's status, its services and their history (202–204). Read only. */
  "system.view": ["root"],
} as const satisfies Record<string, readonly Role[]>;

/**
 * Permissions held in a workspace, by the role there (feature 091). Root holds them in every
 * workspace; anyone else needs a membership with one of these roles.
 */
export const WORKSPACE_PERMISSIONS = {
  /** Create, edit, submit and withdraw your own drafts, propose changes (012, 091). */
  "submissions.create": ["user", "moderator", "admin"],
  /** Open submitted (not draft) submissions read-only; 014's review queue builds on it. */
  "submissions.view_submitted": ["moderator", "admin"],
  /** Approve, request changes on or reject others' submissions, and comment on any (feature 014). */
  "submissions.review": ["moderator", "admin"],
  /** Release any approved submission; authors release their own without it (MVP §2, 015). */
  "submissions.publish": ["moderator", "admin"],
  /** Move and remove dist-tags, deprecate and yank versions (MVP §2, feature 016). */
  "versions.manage": ["moderator", "admin"],
  /** Approve or decline requests to join the workspace (feature 094). */
  "access_requests.answer": ["moderator", "admin"],
  /** Add members, change their roles (admin included) and remove them (feature 092). */
  "members.manage": ["admin"],
  /** Create scopes in the workspace and edit their descriptions (092). */
  "scopes.create": ["admin"],
  /** Edit the workspace's description (092); creating and deleting workspaces stay root's. */
  "workspace.edit": ["admin"],
  /** Rename the workspace (113): its items take the new name, their old ones kept as aliases. */
  "workspace.rename": ["admin"],
  /** Move the workspace's scopes to another workspace, or ask to (115). */
  "scopes.move": ["admin"],
  /** Pin items to the workspace's shelf and order them (feature 125). */
  "pins.manage": ["admin"],
  /** Ask to move one of the workspace's items to another of its scopes (134). */
  "items.move_ask": ["user", "moderator", "admin"],
  /** Move an item to another scope at once, and answer others' requests to (134). */
  "items.move": ["moderator", "admin"],
} as const satisfies Record<string, readonly WorkspaceRole[]>;

export type InstancePermission = keyof typeof INSTANCE_PERMISSIONS;
export type WorkspacePermission = keyof typeof WORKSPACE_PERMISSIONS;
export type Permission = InstancePermission | WorkspacePermission;

/**
 * Who a check is about: the instance role, the memberships for workspace permissions, and their
 * personal workspace (114), which `canInSomeShared` leaves out.
 */
export type Subject = { role: Role; workspaces?: Memberships; personal?: string | null };

const isWorkspacePermission = (permission: Permission): permission is WorkspacePermission =>
  permission in WORKSPACE_PERMISSIONS;

const holdsIn = (user: Subject, permission: WorkspacePermission, workspaceId: string): boolean => {
  if (user.role === "root") return true;
  const role = user.workspaces?.[workspaceId];
  return (
    role !== undefined && (WORKSPACE_PERMISSIONS[permission] as readonly string[]).includes(role)
  );
};

/**
 * The one place authorization is decided (MVP §9.5): actions call `can()` or
 * `requirePermission()`, never compare roles themselves. A workspace permission needs the
 * workspace it's checked in (the scope's, for an item or a submission), so leaving it out doesn't
 * type-check.
 */
type Can = {
  (user: Subject | null, permission: InstancePermission): boolean;
  (user: Subject | null, permission: WorkspacePermission, workspaceId: string): boolean;
};

export const can = ((user: Subject | null, permission: Permission, workspaceId?: string) => {
  if (user === null) return false;
  if (isWorkspacePermission(permission))
    return workspaceId !== undefined && holdsIn(user, permission, workspaceId);
  return (INSTANCE_PERMISSIONS[permission] as readonly string[]).includes(user.role);
}) as Can;

type RequirePermission = {
  (user: Subject | null, permission: InstancePermission): void;
  (user: Subject | null, permission: WorkspacePermission, workspaceId: string): void;
};

/** Throws ForbiddenError unless the user holds the permission (in that workspace). */
export const requirePermission = ((
  user: Subject | null,
  permission: Permission,
  workspaceId?: string,
) => {
  if (
    !(can as (u: Subject | null, p: Permission, w?: string) => boolean)(
      user,
      permission,
      workspaceId,
    )
  )
    throw new ForbiddenError(permission);
}) as RequirePermission;

/**
 * The workspaces where the user holds a workspace permission: `"all"` for root, otherwise the ids
 * of their memberships with a role that has it. For lists and queues filtered to what the user may
 * act on, such as the review queue (091).
 */
export const workspacesWith = (
  user: Subject | null,
  permission: WorkspacePermission,
): "all" | string[] => {
  if (user === null) return [];
  if (user.role === "root") return "all";
  return Object.keys(user.workspaces ?? {}).filter((id) => holdsIn(user, permission, id));
};

/**
 * Whether the user holds a workspace permission in at least one workspace (091): for the nav and
 * the pages behind it, and to refuse someone outright before the check in the item's workspace.
 */
export const canInSome = (user: Subject | null, permission: WorkspacePermission): boolean => {
  const where = workspacesWith(user, permission);
  return where === "all" || where.length > 0;
};

/**
 * The same, leaving out the user's personal workspace (114): for the nav, whose Reviews, Requests
 * and Admin are about shared workspaces. Everyone is their own workspace's admin, so with it every
 * user would get them. Services still use `canInSome`, which counts it.
 */
export const canInSomeShared = (user: Subject | null, permission: WorkspacePermission): boolean => {
  const where = workspacesWith(user, permission);
  return where === "all" || where.some((id) => id !== user?.personal);
};
