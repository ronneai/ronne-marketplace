import { newId } from "../../../db/ids";
import { isUniqueViolation } from "../../../db/locks";
import type { GitTarget } from "../../../git/git-http";
import { type GitRemote, GitRemoteError } from "../../../git/git-remote";
import { checkGitUrl, gitHttpAllowed } from "../../../net/endpoint";
import type { JsonGet } from "../../../net/json-get";
import { requirePermission } from "../../identity/models/permissions";
import type { CurrentUser } from "../../identity/models/user";
import {
  GitConnectionFailedError,
  GitRepositoryChangedError,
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
  /** The git client for a checked repository (`server/git`), for 153 and 154. */
  remote?: (target: GitTarget) => GitRemote;
  /** One GET to a host's API (`server/net/json-get`), for the visibility (4b); left out, it isn't read. */
  jsonGet?: JsonGet;
  /**
   * The hosts the operator lets use plain `http://` (`RONNE_GIT_HTTP_HOSTS`, 211); left out, none:
   * every repository is `https://`.
   */
  httpHosts?: ReadonlySet<string>;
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

/**
 * A repository as a page sees it: never the token, only whether one is kept and opens.
 * `needsHttps`: saved over `http://` on a host the operator doesn't list (before 211, or dropped
 * from `RONNE_GIT_HTTP_HOSTS` since), so it isn't connected to until root gives an `https://` one.
 */
export type GitRepositoryView = Omit<GitRepositoryRow, "tokenEnc" | "createdBy"> & {
  host: string;
  token: TokenState;
  needsHttps: boolean;
};

const NO_HOSTS: ReadonlySet<string> = new Set();

/** The URL checks with the operator's plain-HTTP hosts (211). */
const urlOptions = (deps: GitDeps) => ({ httpHosts: deps.httpHosts ?? NO_HOSTS });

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
  const url = new URL(row.url);
  return {
    ...shown,
    host: url.host,
    token: tokenState(deps, row),
    needsHttps: url.protocol !== "https:" && !gitHttpAllowed(url, urlOptions(deps).httpHosts),
  };
};

/** The form, checked: the URL as checked (never as typed), the rest trimmed and in range. */
const checkInput = (deps: GitDeps, input: GitRepositoryInput) => {
  const name = input.name.trim();
  if (!NAME.test(name)) throw new InvalidGitRepositoryError("name");
  if (input.url.trim() === "") throw new InvalidGitRepositoryError("url");
  const checked = checkGitUrl(input.url, urlOptions(deps));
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

/** Asks the host for a checked URL's visibility, with this token; stores nothing. */
const askVisibility = async (
  deps: GitDeps,
  checked: { url: URL; addresses: readonly string[] | null },
  kind: HostKind,
  token: string | null,
  username: string | null,
): Promise<VisibilityRead> => {
  const allowed = apiOrigins(kind, checked.url);
  let read: VisibilityRead = { visibility: "unknown", outcome: "not asked" };
  if (!deps.jsonGet) return read;
  for (const request of visibilityRequests(kind, checked.url, token, username)) {
    if (!allowed.includes(request.url.origin)) break;
    const answer = await deps.jsonGet({
      url: request.url,
      headers: request.headers,
      addresses: null,
    });
    // No answer, or the host's API down (5xx): the last value read stays.
    if (answer.status === 0 || answer.status >= 500)
      return { visibility: "unknown", outcome: "unreachable" };
    // Azure DevOps answers a refused token with a 203 sign-in page; Bitbucket a private
    // repository it won't show with 403; the others 401, 403 or 404.
    if ([203, 401, 403, 404].includes(answer.status))
      return { visibility: "unknown", outcome: "refused" };
    const visibility = answer.status === 200 ? visibilityFrom(kind, answer.body) : null;
    if (visibility) return { visibility, outcome: "read" };
    read = { visibility: "unknown", outcome: "unreadable" };
  }
  return read;
};

/**
 * Reads the repository's visibility from its host's API (152, 4b), with its own token, and records
 * it with when it was read: on save, on Test connection and before every push (153). The token goes
 * only to the repository's origin or its host's known API origin. No answer at all keeps the last
 * value read.
 */
export const readGitVisibility = async (deps: GitDeps, id: string): Promise<VisibilityRead> => {
  const row = await deps.repo.byId(id);
  if (!row) throw new GitRepositoryNotFoundError();
  const checked = checkGitUrl(row.url, urlOptions(deps));
  if (!checked.ok) throw new GitUrlRefusedError(checked.problem);
  const token =
    row.tokenEnc && deps.authSecret
      ? openToken(deps.authSecret, row.id, checked.url.origin, row.tokenEnc)
      : null;
  const read = await askVisibility(deps, checked, row.hostKind, token, row.username);
  if (read.outcome !== "unreachable")
    await deps.repo.setVisibility(id, read.visibility, (deps.now ?? (() => new Date()))(), {
      url: row.url,
      hostKind: row.hostKind,
    });
  return read;
};

/** Test connection's answer (152): the five lines, the host and branch they name, the visibility. */
export type ConnectionTest = {
  /**
   * `found`: reached, the branch is there; `no branch`: reached, the branch isn't there yet (fine
   * for `push`: 153 creates it); `refused`: the token was refused; `not found`: no repository, or
   * the token can't see it; `unreachable`: no answer from the host.
   */
  result: "found" | "no branch" | "refused" | "not found" | "unreachable";
  host: string;
  branch: string;
  /** What the repository is for: a branch not there yet is fine only for a push. */
  use: GitUse;
  /** Whether a token went with the test: a refusal without one means the repository needs one. */
  withToken: boolean;
  /** When the host was reached: what it says of the repository's visibility. */
  visibility: VisibilityRead | null;
};

/**
 * Connects to the repository as the form has it (152): the token typed now, or the kept one only
 * when it was kept for this repository and this origin (and Remove wasn't asked). Lists the
 * remote's references (git's `info/refs`); nothing is cloned and nothing is written.
 */
const connect = async (
  deps: GitDeps,
  fields: Awaited<ReturnType<typeof checkInput>>,
  row: GitRepositoryRow | null,
  removeToken: boolean,
) => {
  const checked = checkGitUrl(fields.url, urlOptions(deps));
  if (!checked.ok) throw new GitUrlRefusedError(checked.problem);
  let token: string | null = fields.token || null;
  if (!token && row?.tokenEnc && !removeToken) {
    if (!deps.authSecret) throw new GitTokenUnreadableError();
    token = openToken(deps.authSecret, row.id, checked.url.origin, row.tokenEnc);
    // Kept for another origin: it never goes to this one. Unreadable: say so.
    if (token === null && origin(row.url) === checked.url.origin)
      throw new GitTokenUnreadableError();
  }
  if (!deps.remote) throw new Error("connecting needs a git client");
  const credential = token
    ? { username: fields.username ?? defaultUsername(fields.hostKind), token }
    : null;
  const answer = (result: ConnectionTest["result"]): ConnectionTest => ({
    result,
    host: checked.url.host,
    branch: fields.branch,
    use: fields.use,
    withToken: credential !== null,
    visibility: null,
  });
  try {
    const refs = await deps.remote({ url: checked.url, addresses: null, credential }).listRefs();
    return {
      checked,
      token,
      test: answer(
        refs.some((r) => r.ref === `refs/heads/${fields.branch}`) ? "found" : "no branch",
      ),
    };
  } catch (error) {
    if (!(error instanceof GitRemoteError)) throw error;
    const result =
      error.problem === "refused"
        ? "refused"
        : error.problem === "not found"
          ? "not found"
          : "unreachable";
    return { checked, token, test: answer(result) };
  }
};

/** Whether a connection reached the host with the credentials given: what a save needs. */
const reached = (test: ConnectionTest) => test.result === "found" || test.result === "no branch";

/**
 * Test connection (152): the form as it is (`connect`). When reached, reads the visibility, and
 * records it on a saved repository whose URL and host kind didn't change. Saves nothing else.
 */
export const testGitConnection = async (
  deps: GitDeps,
  actor: Pick<GitActor, "user">,
  input: GitRepositoryInput,
  id: string | null,
): Promise<ConnectionTest> => {
  rootOf(actor);
  const fields = checkInput(deps, input);
  const row = id ? await deps.repo.byId(id) : null;
  if (id && !row) throw new GitRepositoryNotFoundError();
  const { checked, token, test } = await connect(deps, fields, row, Boolean(input.removeToken));
  if (!reached(test)) return test;
  const visibility = await askVisibility(deps, checked, fields.hostKind, token, fields.username);
  if (
    row &&
    row.url === fields.url &&
    row.hostKind === fields.hostKind &&
    visibility.outcome !== "unreachable"
  )
    await deps.repo.setVisibility(
      row.id,
      visibility.visibility,
      (deps.now ?? (() => new Date()))(),
      {
        url: row.url,
        hostKind: row.hostKind,
      },
    );
  return { ...test, visibility };
};

/**
 * The check on save (owner, 2026-11-30): any git URL is taken, so a repository is saved only when
 * Ronne reaches it with the credentials given; otherwise the save is refused with the answer.
 */
const requireReach = async (
  deps: GitDeps,
  fields: Awaited<ReturnType<typeof checkInput>>,
  row: GitRepositoryRow | null,
  removeToken: boolean,
) => {
  const { test } = await connect(deps, fields, row, removeToken);
  if (!reached(test)) throw new GitConnectionFailedError(test.result, test.host, test.withToken);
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
  const fields = checkInput(deps, input);
  await requireReach(deps, fields, null, false);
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
  const fields = checkInput(deps, input);
  const before = await deps.repo.byId(id);
  if (!before) throw new GitRepositoryNotFoundError();
  // Only what changes the connection is checked again: a new name or branch isn't.
  if (
    fields.url !== before.url ||
    fields.hostKind !== before.hostKind ||
    fields.username !== before.username ||
    fields.token !== "" ||
    (Boolean(input.removeToken) && before.tokenEnc !== null)
  )
    await requireReach(deps, fields, before, Boolean(input.removeToken));
  const now = (deps.now ?? (() => new Date()))();
  const saved = await nameUnique(() =>
    deps.repo.transaction(async (repo) => {
      const row = await repo.byId(id, true);
      if (!row) throw new GitRepositoryNotFoundError();
      // What was checked (or found unchanged) was read before this lock: another save that changed
      // the connection meanwhile means this edit would store a pair nobody checked.
      if (
        row.url !== before.url ||
        row.hostKind !== before.hostKind ||
        row.username !== before.username ||
        row.tokenEnc !== before.tokenEnc
      )
        throw new GitRepositoryChangedError();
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
      // What an import source listed (201) was this repository's branch, read while it had the Read
      // use: another branch is another listing, and a repository no longer read isn't a source.
      await repo.update(
        id,
        { ...stored, tokenEnc },
        now,
        moved,
        moved || fields.branch !== row.branch || fields.use === "push",
      );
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
  const checked = checkGitUrl(row.url, urlOptions(deps));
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
    remote: deps.remote({ url: checked.url, addresses: null, credential }),
  };
};
