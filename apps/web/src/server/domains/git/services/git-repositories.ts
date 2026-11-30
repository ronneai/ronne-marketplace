import { newId } from "../../../db/ids";
import { isUniqueViolation } from "../../../db/locks";
import type { GitTarget } from "../../../git/git-http";
import type { GitRemote } from "../../../git/git-remote";
import { checkEndpoint, checkGitUrl, type Resolver } from "../../../net/endpoint";
import type { JsonGet } from "../../../net/json-get";
import { requirePermission } from "../../identity/models/permissions";
import type { CurrentUser } from "../../identity/models/user";
import {
  GitRepositoryNameTakenError,
  GitRepositoryNotFoundError,
  GitTokenUnreadableError,
  GitUrlRefusedError,
  InvalidGitRepositoryError,
} from "../exceptions/errors";
import {
  DEFAULT_BRANCH,
  defaultUsername,
  type GitUse,
  guessHostKind,
  HOST_KINDS,
  type HostKind,
  isBranchName,
  isOneLine,
  MAX_TOKEN,
  MAX_USERNAME,
  NAME,
  openToken,
  sealToken,
  type TokenState,
  USES,
  type Visibility,
} from "../models/git-repository";
import { apiOrigins, visibilityFrom, visibilityRequests } from "../models/visibility";
import type {
  GitRepositoryRepository,
  GitRepositoryRow,
} from "../repositories/git-repository-repository";

export type GitDeps = {
  repo: GitRepositoryRepository;
  /** AUTH_SECRET, to seal and open the tokens; null on an instance not set up. */
  authSecret: string | null;
  /** The operator's RONNE_GIT_HOSTS, parsed. */
  allowedHosts: ReadonlySet<string>;
  resolve: Resolver;
  /** The git client for a checked repository (`server/git`), for 153 and 154. */
  remote?: (target: GitTarget) => GitRemote;
  /** One GET to a host's API (`server/net/json-get`), for the visibility (4b); left out, it isn't read. */
  jsonGet?: JsonGet;
  now?: () => Date;
};

/** What reading the visibility found (4b), and why when it's `unknown`. */
export type VisibilityRead = {
  visibility: Visibility;
  /**
   * `read`: the host said; `refused`: the host refused the token or can't show the repository;
   * `unreadable`: an answer Ronne can't read; `unreachable`: no answer, or the API down (a 5xx):
   * the last value read stays;
   * `not asked`: a host Ronne can't ask (`other`, Bitbucket Data Center).
   */
  outcome: "read" | "refused" | "unreadable" | "unreachable" | "not asked";
};

export type GitActor = { user: CurrentUser | null; ip: string | null };

/** The signed-in root, or ForbiddenError: git repositories are root's alone (152, decision 3). */
const rootOf = (actor: Pick<GitActor, "user">): CurrentUser => {
  requirePermission(actor.user, "settings.manage");
  return actor.user as CurrentUser;
};

/** The form as typed. Empty strings are "not typed". */
export type GitRepositoryInput = {
  name: string;
  url: string;
  hostKind?: string;
  branch?: string;
  use: string;
  username?: string;
  /** A new token: replaces the kept one. Empty keeps it (or none, on a new repository). */
  token?: string;
  /** Removes the kept token. */
  removeToken?: boolean;
};

/** A repository as a page sees it: never the token, only whether one is kept and opens. */
export type GitRepositoryView = Omit<GitRepositoryRow, "tokenEnc" | "createdBy"> & {
  host: string;
  token: TokenState;
};

const origin = (url: string) => new URL(url).origin;

const tokenState = (deps: GitDeps, row: GitRepositoryRow): TokenState => {
  if (row.tokenEnc === null) return "none";
  if (!deps.authSecret) return "unreadable";
  return openToken(deps.authSecret, row.id, origin(row.url), row.tokenEnc) === null
    ? "unreadable"
    : "set";
};

const view = (deps: GitDeps, row: GitRepositoryRow): GitRepositoryView => {
  const { tokenEnc: _token, createdBy: _by, ...shown } = row;
  return { ...shown, host: new URL(row.url).host, token: tokenState(deps, row) };
};

/** The form, checked: the URL as checked (never as typed), the rest trimmed and in range. */
const checkInput = async (deps: GitDeps, input: GitRepositoryInput) => {
  const name = input.name.trim();
  if (!NAME.test(name)) throw new InvalidGitRepositoryError("name");
  if (input.url.trim() === "") throw new InvalidGitRepositoryError("url");
  const checked = await checkGitUrl(input.url, {
    allowedHosts: deps.allowedHosts,
    resolve: deps.resolve,
  });
  if (!checked.ok) throw new GitUrlRefusedError(checked.problem);
  const kindTyped = input.hostKind?.trim() ?? "";
  if (kindTyped !== "" && !(HOST_KINDS as readonly string[]).includes(kindTyped))
    throw new InvalidGitRepositoryError("hostKind");
  const hostKind = (kindTyped || guessHostKind(checked.url)) as HostKind;
  const branch = input.branch?.trim() || DEFAULT_BRANCH;
  if (!isBranchName(branch)) throw new InvalidGitRepositoryError("branch");
  if (!(USES as readonly string[]).includes(input.use)) throw new InvalidGitRepositoryError("use");
  const username = input.username?.trim() ?? "";
  if (username.length > MAX_USERNAME || !isOneLine(username))
    throw new InvalidGitRepositoryError("username");
  const token = input.token?.trim() ?? "";
  if (token.length > MAX_TOKEN || !isOneLine(token)) throw new InvalidGitRepositoryError("token");
  if (token !== "" && !deps.authSecret) throw new InvalidGitRepositoryError("noAuthSecret");
  return {
    name,
    url: checked.url.href,
    hostKind,
    branch,
    use: input.use as GitUse,
    username: username || null,
    token,
  };
};

/**
 * Runs a save, reading a unique violation as the name being taken: two saves with one name at once
 * both pass the check under READ COMMITTED, and the database refuses the second. Its own error is
 * never passed on: on MySQL it carries the statement, URL and sealed token included.
 */
const nameUnique = async <T>(save: () => Promise<T>): Promise<T> => {
  try {
    return await save();
  } catch (error) {
    if (isUniqueViolation(error)) throw new GitRepositoryNameTakenError();
    throw error;
  }
};

/** The audit's words for a repository: never the token, and of the URL only its host. */
const described = (fields: { name: string; url: string; branch: string; use: GitUse }) => ({
  name: fields.name,
  host: new URL(fields.url).host,
  branch: fields.branch,
  use: fields.use,
});

/**
 * Reads the repository's visibility from its host's API (152, 4b), with its own token, and records
 * it with when it was read: on save, on Test connection and before every push (153). The token goes
 * only to the repository's origin or its host's known API origin, and the API host passes the same
 * URL checks. No answer at all keeps the last value read.
 */
export const readGitVisibility = async (deps: GitDeps, id: string): Promise<VisibilityRead> => {
  const row = await deps.repo.byId(id);
  if (!row) throw new GitRepositoryNotFoundError();
  const checks = { allowedHosts: deps.allowedHosts, resolve: deps.resolve };
  const checked = await checkGitUrl(row.url, checks);
  if (!checked.ok) throw new GitUrlRefusedError(checked.problem);
  const token =
    row.tokenEnc && deps.authSecret
      ? openToken(deps.authSecret, row.id, checked.url.origin, row.tokenEnc)
      : null;
  const allowed = apiOrigins(row.hostKind, checked.url);
  let read: VisibilityRead = { visibility: "unknown", outcome: "not asked" };
  if (deps.jsonGet)
    for (const request of visibilityRequests(row.hostKind, checked.url, token, row.username)) {
      if (!allowed.includes(request.url.origin)) break;
      let addresses = checked.addresses;
      if (request.url.origin !== checked.url.origin) {
        const api = await checkEndpoint(request.url.href, checks);
        if (!api.ok) {
          read = { visibility: "unknown", outcome: "unreachable" };
          break;
        }
        addresses = api.addresses;
      }
      const answer = await deps.jsonGet({ url: request.url, headers: request.headers, addresses });
      // No answer, or the host's API down (5xx): the last value read stays.
      if (answer.status === 0 || answer.status >= 500) {
        read = { visibility: "unknown", outcome: "unreachable" };
        break;
      }
      // Azure DevOps answers a refused token with a 203 sign-in page; Bitbucket a private
      // repository it won't show with 403; the others 401, 403 or 404.
      if ([203, 401, 403, 404].includes(answer.status)) {
        read = { visibility: "unknown", outcome: "refused" };
        break;
      }
      const visibility = answer.status === 200 ? visibilityFrom(row.hostKind, answer.body) : null;
      if (visibility) {
        read = { visibility, outcome: "read" };
        break;
      }
      read = { visibility: "unknown", outcome: "unreadable" };
    }
  if (read.outcome !== "unreachable")
    await deps.repo.setVisibility(id, read.visibility, (deps.now ?? (() => new Date()))(), {
      url: row.url,
      hostKind: row.hostKind,
    });
  return read;
};

/** After a save: the visibility read again, never failing the save that already happened. */
const withVisibility = async (deps: GitDeps, saved: GitRepositoryView) => {
  if (!deps.jsonGet) return saved;
  try {
    await readGitVisibility(deps, saved.id);
  } catch {
    return saved;
  }
  const row = await deps.repo.byId(saved.id);
  return row ? view(deps, row) : saved;
};

/** Admin › Settings › Git repositories (152): every linked repository, root only. */
export const listGitRepositories = async (
  deps: GitDeps,
  actor: Pick<GitActor, "user">,
): Promise<GitRepositoryView[]> => {
  rootOf(actor);
  return (await deps.repo.list()).map((row) => view(deps, row));
};

export const addGitRepository = async (
  deps: GitDeps,
  actor: GitActor,
  input: GitRepositoryInput,
): Promise<GitRepositoryView> => {
  const root = rootOf(actor);
  const fields = await checkInput(deps, input);
  const now = (deps.now ?? (() => new Date()))();
  const added = await nameUnique(() =>
    deps.repo.transaction(async (repo) => {
      if (await repo.idByName(fields.name)) throw new GitRepositoryNameTakenError();
      const id = newId();
      const tokenEnc =
        fields.token && deps.authSecret
          ? sealToken(deps.authSecret, id, origin(fields.url), fields.token)
          : null;
      const { token: _typed, ...stored } = fields;
      await repo.insert({ ...stored, tokenEnc, id, createdBy: root.id, now });
      await repo.recordAudit(
        {
          actorId: root.id,
          action: "git_repository.created",
          target: { type: "instance" },
          metadata: { ...described(fields), ...(tokenEnc ? { tokenChange: "set" } : {}) },
          ipAddress: actor.ip,
        },
        now,
      );
      const row = await repo.byId(id);
      if (!row) throw new GitRepositoryNotFoundError();
      return view(deps, row);
    }),
  );
  return withVisibility(deps, added);
};

/**
 * Saves an edit (152). The token: a typed one replaces the kept one; Remove takes it away; left
 * empty, it stays, unless the URL's origin changed, which removes it (a token typed for one host
 * never goes to another).
 */
export const updateGitRepository = async (
  deps: GitDeps,
  actor: GitActor,
  id: string,
  input: GitRepositoryInput,
): Promise<GitRepositoryView> => {
  const root = rootOf(actor);
  const fields = await checkInput(deps, input);
  const now = (deps.now ?? (() => new Date()))();
  const saved = await nameUnique(() =>
    deps.repo.transaction(async (repo) => {
      const row = await repo.byId(id, true);
      if (!row) throw new GitRepositoryNotFoundError();
      const owner = await repo.idByName(fields.name);
      if (owner && owner !== id) throw new GitRepositoryNameTakenError();
      const newOrigin = origin(fields.url);
      let tokenEnc = row.tokenEnc;
      let tokenChange: "set" | "replaced" | "removed" | null = null;
      if (fields.token && deps.authSecret) {
        tokenEnc = sealToken(deps.authSecret, id, newOrigin, fields.token);
        tokenChange = row.tokenEnc ? "replaced" : "set";
      } else if (row.tokenEnc && (input.removeToken || newOrigin !== origin(row.url))) {
        tokenEnc = null;
        tokenChange = "removed";
      }
      const { token: _typed, ...stored } = fields;
      // Another URL or host is another repository: what was read of the old one doesn't hold.
      const moved = fields.url !== row.url || fields.hostKind !== row.hostKind;
      await repo.update(id, { ...stored, tokenEnc }, now, moved);
      await repo.recordAudit(
        {
          actorId: root.id,
          action: "git_repository.updated",
          target: { type: "instance" },
          metadata: { ...described(fields), ...(tokenChange ? { tokenChange } : {}) },
          ipAddress: actor.ip,
        },
        now,
      );
      const saved = await repo.byId(id);
      if (!saved) throw new GitRepositoryNotFoundError();
      return view(deps, saved);
    }),
  );
  return withVisibility(deps, saved);
};

/** Removes a repository and its token (152). What 153 pushed stays on the host. */
export const removeGitRepository = async (
  deps: GitDeps,
  actor: GitActor,
  id: string,
): Promise<void> => {
  const root = rootOf(actor);
  const now = (deps.now ?? (() => new Date()))();
  await deps.repo.transaction(async (repo) => {
    const row = await repo.byId(id, true);
    if (!row || !(await repo.remove(id))) throw new GitRepositoryNotFoundError();
    await repo.recordAudit(
      {
        actorId: root.id,
        action: "git_repository.removed",
        target: { type: "instance" },
        metadata: { ...described(row), ...(row.tokenEnc ? { tokenChange: "removed" } : {}) },
        ipAddress: actor.ip,
      },
      now,
    );
  });
};

/**
 * The git client for a repository (152), for 153's pushes and 154's imports: the URL checked again
 * (DNS can change), and the token opened in memory for this run only. No actor: the jobs call it.
 */
export const gitRemoteFor = async (
  deps: GitDeps,
  id: string,
): Promise<{ repository: GitRepositoryView; remote: GitRemote }> => {
  const row = await deps.repo.byId(id);
  if (!row) throw new GitRepositoryNotFoundError();
  const checked = await checkGitUrl(row.url, {
    allowedHosts: deps.allowedHosts,
    resolve: deps.resolve,
  });
  if (!checked.ok) throw new GitUrlRefusedError(checked.problem);
  let credential: GitTarget["credential"] = null;
  if (row.tokenEnc) {
    const token = deps.authSecret
      ? openToken(deps.authSecret, row.id, checked.url.origin, row.tokenEnc)
      : null;
    if (token === null) throw new GitTokenUnreadableError();
    credential = { username: row.username ?? defaultUsername(row.hostKind), token };
  }
  if (!deps.remote) throw new Error("gitRemoteFor needs a git client");
  return {
    repository: view(deps, row),
    remote: deps.remote({ url: checked.url, addresses: checked.addresses, credential }),
  };
};
