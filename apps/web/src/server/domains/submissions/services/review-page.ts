import type { ManifestIssue, RiskFlag } from "@ronneai/core";
import { parseManifest, riskFlags } from "@ronneai/core";
import { isId } from "../../../db/ids";
import { can } from "../../identity/models/permissions";
import { type ImportFlag, importFlags } from "../../imports/models/import-permission";
import { SubmissionNotFoundError, SubmissionsError } from "../exceptions/errors";
import {
  type ManifestFieldChange,
  manifestChanges,
  type SuggestedBump,
  suggestBump,
} from "../models/bump";
import { type FileChange, isUnreleased, reviewDiff } from "../models/diff";
import type { ReviewEvent, Revision, RevisionFile } from "../models/review";
import { type ScanGate, scanGate } from "../models/scan-gate";
import { canTransition, OPEN_STATUSES } from "../models/status";
import {
  fileBytes,
  itemRefOf,
  MANIFEST_PATH,
  type Submission,
  toPackageFile,
} from "../models/submission";
import { noteApplies, type SubmissionRepository } from "../repositories/submission-repository";
import { allows, type DecisionOption, decisionsFor } from "./decisions";
import { requireSignedIn } from "./membership";
import { baseFilesOf, staleVersion } from "./proposals";
import { type Dependent, dependentsOf } from "./reviews";
import { allIssues, type SubmissionActor, type SubmissionDeps } from "./submissions";

/** Everything the review page, and the author's view of it, shows (feature 014). */
export type ReviewView = {
  submission: Submission & { authorName: string };
  mine: boolean;
  revisions: Revision[];
  /** The latest revision and its files; null before the first submit. */
  current: { number: number; files: RevisionFile[] } | null;
  /** The revision before it, which "Changes since" compares with; null for revision 1. */
  previous: number | null;
  changes: FileChange[];
  /** Files under `.ronne/` that changed too (031): named, not diffed, since they aren't released. */
  unreleased: string[];
  flags: RiskFlag[];
  /** An imported draft's flags (154): *Imported*, and its permission note's; empty otherwise. */
  importFlags: ImportFlag[];
  /** Where an imported draft came from (154); null when it wasn't imported. */
  imported: ImportView | null;
  issues: ManifestIssue[];
  /** What the security scan's gate (137) says of approving the latest revision. */
  gate: ScanGate;
  events: ReviewEvent[];
  /** The item's published versions, yanked ones included: the publish dialog's preview (015), and
   * whether the page links to the Versions page (016). */
  published: string[];
  /** The decisions the viewer sees (058): allowed, or disabled with the reason. */
  decisions: DecisionOption[];
  can: {
    decide: boolean;
    override: boolean;
    comment: boolean;
    publish: boolean;
    /** Request changes on an approved submission, before it's released (056). */
    sendBack: boolean;
  };
  /** For a reviewer who may reject it: the open submissions that depend on it (056). */
  dependents: Dependent[];
  /** For a change proposal (017): what it changes against its base version. Null for new items. */
  proposal: ProposalView | null;
};

export type ProposalView = {
  baseVersion: string;
  /** The newer version it has to be rebased onto, or null. */
  stale: string | null;
  /** The latest revision against the base version's files; null if they couldn't be read. */
  changes: FileChange[] | null;
  /** Files under `.ronne/` the proposal has, which the base, a released version, never does. */
  unreleased: string[];
  manifest: ManifestFieldChange[];
  /** The bump the publish dialog suggests. */
  suggested: SuggestedBump | null;
};

const manifestOf = (files: readonly RevisionFile[]): Record<string, unknown> | null => {
  const file = files.find((f) => f.path === MANIFEST_PATH);
  return file ? (parseManifest(new TextDecoder().decode(fileBytes(file))).manifest ?? null) : null;
};

/** A proposal's comparison with its base; the diff is left out if the base can't be read. */
const proposalView = async (
  deps: SubmissionDeps,
  submission: Submission,
  files: readonly RevisionFile[] | null,
): Promise<ProposalView | null> => {
  if (!submission.proposal) return null;
  const registry = deps.registry ?? deps.repo.registry();
  const stale = await staleVersion(registry, submission);
  let base: RevisionFile[] | null = null;
  if (deps.storage && files)
    try {
      base = await baseFilesOf(
        { storage: deps.storage, limits: deps.limits },
        registry,
        submission,
      );
    } catch (error) {
      if (!(error instanceof SubmissionsError)) throw error;
    }
  const before = base ? manifestOf(base) : null;
  const after = files ? manifestOf(files) : null;
  const diff = base && files ? reviewDiff(base, files) : null;
  // The bump is about what's released: a canvas layout isn't a new file of the item.
  const released = (side: readonly RevisionFile[]) =>
    side.map((f) => f.path).filter((path) => !isUnreleased(path));
  return {
    baseVersion: submission.proposal.baseVersion,
    stale,
    changes: diff?.changes ?? null,
    unreleased: diff?.unreleased ?? [],
    manifest: before && after ? manifestChanges(before, after) : [],
    suggested:
      base && files && before && after
        ? suggestBump(
            { manifest: before, paths: released(base) },
            { manifest: after, paths: released(files) },
          )
        : null,
  };
};

/** An imported submission's provenance and flags (154), as the review page shows them. */
export type ImportView = {
  sourceUrl: string;
  sourcePath: string;
  commit: string;
  license: string | null;
  setAside: string[];
  /** The note that applies, as anyone who may read the draft sees it: never its proof. */
  permission: { from: string; how: string; text: string; url: string | null } | null;
  hasProof: boolean;
  /** Whether the viewer may download the proof: root and the workspace's moderators. */
  canReadProof?: boolean;
  /** Whether the viewer may withdraw the note that applies: root alone (154). */
  canWithdraw?: boolean;
  /** Why the security scan doesn't look at it here, so the flag says it wasn't scanned: off, or not its type. */
  notScanned?: "off" | "type" | null;
  withdrawnAt: Date | null;
};

const importOf = async (
  repo: Pick<SubmissionRepository, "importOf">,
  submissionId: string,
): Promise<{ flags: ImportFlag[]; view: ImportView | null }> => {
  const record = await repo.importOf(submissionId);
  if (!record) return { flags: [], view: null };
  const applies = noteApplies(record);
  return {
    flags: importFlags({
      hasPermission: applies,
      withdrawnAt: record.withdrawnAt,
      pushAllowedAt: record.pushAllowedAt,
    }),
    view: {
      sourceUrl: record.sourceUrl,
      sourcePath: record.sourcePath,
      commit: record.commit,
      license: record.license,
      setAside: record.licenseSetAside,
      permission:
        applies && record.permission
          ? {
              from: record.permission.from,
              how: record.permission.how,
              text: record.permission.text,
              url: record.permission.url,
            }
          : null,
      hasProof: applies && Boolean(record.permission?.fileKey),
      withdrawnAt: applies ? record.withdrawnAt : null,
    },
  };
};

/**
 * A change proposal's suggested bump (017), from its latest revision against its base version;
 * null for a new item, or when the base can't be read. Releasing many at once (055) uses it.
 */
export const suggestedBumpOf = async (deps: SubmissionDeps, submission: Submission) => {
  if (!submission.proposal) return null;
  const latest = (await deps.repo.revisions(submission.id)).at(-1);
  const files = latest ? await deps.repo.revisionFiles(latest.id) : null;
  return (await proposalView(deps, submission, files))?.suggested?.bump ?? null;
};

/**
 * A submission as a review: the author sees their own, moderators and root (`submissions.review`)
 * any that isn't a draft. Anyone else gets SubmissionNotFoundError. Everything is read from the
 * latest revision, so reviewers see exactly what was submitted.
 */
export const getReview = async (
  deps: SubmissionDeps,
  actor: SubmissionActor,
  id: string,
): Promise<ReviewView> => {
  requireSignedIn(actor);
  const found = isId(id) ? await deps.repo.find(id) : null;
  const mine = found?.authorId === actor.user?.id;
  // A moderator of its workspace, or root (091).
  const reviewer = !!found && can(actor.user, "submissions.review", found.workspace.id);
  if (!found || !(mine || (reviewer && found.status !== "draft")))
    throw new SubmissionNotFoundError();
  const submission = found;
  // The author acts on their own while still a member of its workspace (091).
  const member = can(actor.user, "submissions.create", submission.workspace.id);

  const revisions = await deps.repo.revisions(submission.id);
  const latest = revisions.at(-1);
  const before = revisions.at(-2);
  const files = latest ? await deps.repo.revisionFiles(latest.id) : [];
  const previousFiles = before ? await deps.repo.revisionFiles(before.id) : null;
  const manifestFile = files.find((file) => file.path === MANIFEST_PATH);
  const manifest = manifestFile
    ? parseManifest(new TextDecoder().decode(fileBytes(manifestFile))).manifest
    : null;

  const submitted = submission.status === "submitted";
  const approved = submission.status === "approved";
  // Approved: the publish dialog's preview. Published: the link to the Versions page.
  const item =
    approved || submission.status === "published"
      ? await deps.repo.registry().findItem(itemRefOf(submission))
      : null;
  const published = item
    ? (await deps.repo.registry().publishedVersions(item.id)).map((v) => v.version)
    : [];
  const diff = latest ? reviewDiff(previousFiles, files) : { changes: [], unreleased: [] };
  const proposal = await proposalView(deps, submission, latest ? files : null);
  // The security scan's gate (137): what blocks approving the latest revision, if anything.
  const gate = scanGate(
    deps.scanGate,
    submission,
    (await deps.repo.latestScans([submission.id])).get(submission.id) ?? null,
  );
  const decisions = decisionsFor(actor, { ...submission, stale: proposal?.stale ?? null, gate });
  return {
    submission: {
      ...submission,
      authorName: (await deps.repo.userName(submission.authorId)) ?? "A former user",
    },
    mine,
    revisions,
    current: latest ? { number: latest.number, files } : null,
    previous: before?.number ?? null,
    changes: diff.changes,
    unreleased: diff.unreleased,
    flags: manifest ? riskFlags(manifest, files.map(toPackageFile)) : [],
    // An imported draft's flags (154): *Imported*, and its permission note's, from its provenance.
    ...(await (async () => {
      const imported = await importOf(deps.repo, submission.id);
      // The proof is root's and the workspace's moderators' to read (154): the reviewers here.
      return {
        importFlags: imported.flags,
        imported: imported.view
          ? {
              ...imported.view,
              canReadProof: reviewer,
              canWithdraw:
                actor.user?.role === "root" &&
                imported.view.permission !== null &&
                imported.view.withdrawnAt === null,
              notScanned: !deps.scanGate
                ? null
                : !deps.scanGate.enabled
                  ? "off"
                  : !deps.scanGate.types.includes(submission.type)
                    ? "type"
                    : null,
            }
          : null,
      };
    })()),
    issues: latest ? await allIssues(deps, deps.repo, submission, files) : [],
    events: await deps.repo.events(submission.id),
    published,
    proposal,
    decisions,
    gate,
    // The flags come from the same rules as the decisions (058), so the two never disagree.
    can: {
      decide: submitted && allows(decisions, "reject"),
      override: decisions.some((option) => option.decision === "override"),
      comment: (reviewer || (mine && member)) && OPEN_STATUSES.includes(submission.status),
      publish:
        approved &&
        ((mine && member) || can(actor.user, "submissions.publish", submission.workspace.id)),
      sendBack: approved && allows(decisions, "request_changes"),
    },
    dependents:
      reviewer && !mine && submitted ? await dependentsOf(deps, actor, submission.id) : [],
  };
};
