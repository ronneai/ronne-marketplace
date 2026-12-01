import fs from "node:fs";
import git, { Errors } from "isomorphic-git";
import { type GitHttpOptions, type GitTarget, gitHttp } from "./git-http";
import {
  type GitRemote,
  GitRemoteError,
  type GitSnapshot,
  type GitSnapshotEntry,
} from "./git-remote";

/** The host's ref `ref` names: `HEAD`'s target for null, a branch, a tag, or a commit at a tip. */
const resolveRef = (
  refs: readonly { ref: string; oid: string; target?: string }[],
  ref: string | null,
): { name: string; oid: string } | null => {
  if (ref === null) {
    const head = refs.find((r) => r.ref === "HEAD");
    const target = head?.target ?? refs.find((r) => r.ref !== "HEAD" && r.oid === head?.oid)?.ref;
    const named = target ? refs.find((r) => r.ref === target) : undefined;
    return named ? { name: named.ref, oid: named.oid } : null;
  }
  for (const name of [`refs/heads/${ref}`, `refs/tags/${ref}`]) {
    const found = refs.find((r) => r.ref === name);
    if (found) return { name: found.ref, oid: found.oid };
  }
  // A commit id: only one a branch points at, as a shallow fetch can reach no other.
  if (/^[0-9a-f]{40}$/.test(ref)) {
    const found = refs.find((r) => r.ref.startsWith("refs/heads/") && r.oid === ref);
    return found ? { name: found.ref, oid: found.oid } : null;
  }
  return null;
};

/** isomorphic-git's errors, and the client's own, as the problems Ronne shows (152). */
const asRemoteError = (error: unknown): GitRemoteError => {
  if (error instanceof GitRemoteError) return error;
  if (error instanceof Errors.HttpError) {
    const status = error.data.statusCode;
    if (status === 401 || status === 403) return new GitRemoteError("refused", `HTTP ${status}`);
    if (status === 404) return new GitRemoteError("not found", "HTTP 404");
    return new GitRemoteError("protocol", `HTTP ${status}`);
  }
  if (error instanceof Errors.PushRejectedError)
    return new GitRemoteError("not fast-forward", error.message);
  // isomorphic-git wraps the client's errors in its own; keep the client's word when it gave one.
  const cause = (error as { caller?: string; data?: unknown; cause?: unknown }).cause;
  if (cause instanceof GitRemoteError) return cause;
  return new GitRemoteError("protocol", error instanceof Error ? error.message : String(error));
};

const failing = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw asRemoteError(error);
  }
};

/**
 * The `GitRemote` for one repository (152), through isomorphic-git (MIT, pure JavaScript) over the
 * checked HTTP client: no `git` program, which is GPL-2.0 and isn't in the image or the bundles.
 */
export const isomorphicGitRemote = (target: GitTarget, options: GitHttpOptions = {}): GitRemote => {
  const url = target.url.href.replace(/\/$/, "");
  // One client per operation, so each counts its own bytes.
  const http = () => gitHttp(target, options);

  return {
    listRefs: () =>
      failing(async () =>
        (await git.listServerRefs({ http: http(), url, protocolVersion: 1 })).map((r) => ({
          ref: r.ref,
          oid: r.oid,
        })),
      ),

    checkout: (dir, branch) =>
      failing(async () => {
        const refs = await git.listServerRefs({ http: http(), url, protocolVersion: 1 });
        if (refs.some((r) => r.ref === `refs/heads/${branch}`)) {
          await git.clone({
            fs,
            http: http(),
            dir,
            url,
            ref: branch,
            singleBranch: true,
            depth: 1,
            noTags: true,
          });
          return { created: false };
        }
        await git.init({ fs, dir, defaultBranch: branch });
        await git.addRemote({ fs, dir, remote: "origin", url });
        return { created: true };
      }),

    commitAll: (dir, message, author) =>
      failing(async () => {
        const matrix = await git.statusMatrix({ fs, dir });
        // [file, HEAD, workdir, stage]: 1 and 1 everywhere is unchanged.
        const changed = matrix.filter(
          ([, head, work, stage]) => !(head === 1 && work === 1 && stage === 1),
        );
        if (changed.length === 0) return null;
        for (const [filepath, , work] of changed) {
          if (work === 0) await git.remove({ fs, dir, filepath });
          else await git.add({ fs, dir, filepath });
        }
        return git.commit({ fs, dir, message, author });
      }),

    snapshot: (gitdir, ref, limits) =>
      failing(async () => {
        const refs = await git.listServerRefs({
          http: http(),
          url,
          protocolVersion: 1,
          symrefs: true,
        });
        const resolved = resolveRef(refs, ref);
        if (!resolved) throw new GitRemoteError("not found", `no ref ${ref ?? "HEAD"}`);
        await git.init({ fs, gitdir, bare: true });
        await git.addRemote({ fs, gitdir, remote: "origin", url });
        const fetched = await git.fetch({
          fs,
          http: http(),
          gitdir,
          remote: "origin",
          ref: resolved.name,
          remoteRef: resolved.name,
          singleBranch: true,
          depth: 1,
          tags: false,
        });
        // An annotated tag points at its tag object: its commit is what it tags.
        let commit = fetched.fetchHead ?? resolved.oid;
        for (let peel = 0; peel < 5; peel += 1) {
          const object = await git.readObject({ fs, gitdir, oid: commit });
          if (object.type !== "tag") break;
          commit = (await git.readTag({ fs, gitdir, oid: commit })).tag.object;
        }
        const entries: GitSnapshotEntry[] = [];
        let bytes = 0;
        await git.walk({
          fs,
          gitdir,
          trees: [git.TREE({ ref: commit })],
          map: async (path, [entry]) => {
            if (path === "." || !entry) return true;
            const type = await entry.type();
            const mode = await entry.mode();
            if (type === "tree") return true;
            if (entries.length + 1 > limits.maxFiles)
              throw new GitRemoteError("too large", `more than ${limits.maxFiles} files`);
            if (type === "commit") entries.push({ path, kind: "submodule" });
            else if (mode === 0o120000) entries.push({ path, kind: "link" });
            else {
              const content = (await entry.content()) ?? new Uint8Array();
              bytes += content.byteLength;
              if (bytes > limits.maxBytes)
                throw new GitRemoteError("too large", `more than ${limits.maxBytes} bytes`);
              entries.push({ path, kind: "file", bytes: content, executable: mode === 0o100755 });
            }
            return true;
          },
        });
        entries.sort((a, b) => (a.path < b.path ? -1 : 1));
        const snapshot: GitSnapshot = {
          ref: resolved.name,
          commit,
          entries,
        };
        return snapshot;
      }),

    push: (dir, branch) =>
      failing(async () => {
        const result = await git.push({
          fs,
          http: http(),
          dir,
          url,
          ref: branch,
          remoteRef: branch,
          force: false,
        });
        const answer = result.refs[`refs/heads/${branch}`];
        if (!result.ok || (answer && !answer.ok))
          throw new GitRemoteError(
            /fast.?forward|non-fast|fetch first/i.test(answer?.error ?? result.error ?? "")
              ? "not fast-forward"
              : "protocol",
            answer?.error ?? result.error ?? "push refused",
          );
      }),
  };
};
