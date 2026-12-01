import type { ItemType, RiskFlag } from "@ronneai/core";

/**
 * An item by its name's parts (118): its workspace (`global` when left out), scope and own name, as
 * `@scope/name` or `@workspace/scope/name` reads.
 */
export type ItemRef = { workspace?: string | null; scope: string; name: string };

/** A published item (feature 015): created by its first release. */
export type Item = {
  id: string;
  /** Its full name now (118): `@scope/name` in `global`, `@workspace/scope/name` elsewhere. */
  fullName: string;
  scope: { id: string; name: string };
  /** Its scope's workspace (090), by name. */
  workspace: string;
  /** The same workspace's id, where its versions are managed (091). */
  workspaceId: string;
  /** Whether that workspace is private (093): only its members and root see the item. */
  privateWorkspace: boolean;
  /** Whether it's someone's personal workspace (114), named after them; private too. */
  personalWorkspace: boolean;
  name: string;
  type: ItemType;
  description: string;
  ownerId: string | null;
  createdAt: Date;
  /** Artifact downloads through the API (018, 019). */
  downloadCount: number;
};

/** One file of a published version, as the catalogue lists it. */
export type VersionFile = { path: string; size: number; executable: boolean };

/** A published version, without its manifest and README. */
export type ItemVersion = {
  id: string;
  itemId: string;
  version: string;
  sha256: string;
  size: number;
  /** Where its `.tgz` is in the StorageAdapter. */
  artifactPath: string;
  publishedAt: Date;
  yankedAt: Date | null;
  yankReason: string | null;
  deprecatedMessage: string | null;
  publishedBy: string;
  /** The publisher's name, or null if the user is gone. */
  publishedByName: string | null;
  /** `@scope/name` → range, from the version's manifest. */
  dependencies: Record<string, string>;
  /** The AI tools its manifest turns off (026). */
  disabledTargets: string[];
};

export type NewItemVersion = {
  itemId: string;
  version: string;
  manifest: unknown;
  readme: string | null;
  files: VersionFile[];
  notes: string | null;
  artifactPath: string;
  sha256: string;
  size: number;
  publishedBy: string;
  publishedAt: Date;
  /** The submission it was released from; null for versions made outside the review flow. */
  submissionId: string | null;
  /** Resolved to item ids, as `version_dependencies` stores them. */
  dependencies: { itemId: string; range: string }[];
  /** What it can do (014), from the files it was released with; the catalogue shows them (018). */
  riskFlags: RiskFlag[];
  /** False when released without review from its author's personal workspace (114). */
  reviewed?: boolean;
};

/** What an item page shows of one version (feature 018), beyond its row in the list. */
export type VersionDetail = {
  manifest: Record<string, unknown>;
  readme: string | null;
  files: VersionFile[];
  notes: string | null;
  riskFlags: RiskFlag[];
  /** The submission it was released from (015); null when it wasn't released through review. */
  submissionId: string | null;
  /** Where it came from when it was imported (154): its source and licence, and its note's state. */
  imported?: {
    sourceUrl: string;
    sourcePath: string;
    commit: string;
    license: string | null;
    /** The lines the licence match set aside, for a person to read (decision 8). */
    setAside: string[];
    /** A permission note applies to it (decision 3); `withdrawn` once root withdrew it. */
    permission: "none" | "recorded" | "withdrawn";
    /** The note, when one applies: who gave it, how, and its text (never its proof). */
    note: { from: string; how: string; text: string } | null;
  } | null;
};

/** A published item whose listed version depends on another, with the range it asks for (045). */
export type Dependent = {
  /** Its workspace's name (118), which its full name includes outside `global`. */
  workspace: string;
  scope: string;
  name: string;
  type: ItemType;
  /** Its listed version. */
  version: string;
  range: string;
};

/**
 * Who approved a version's submission (014, 045): the latest `approve` or root's `override`. `by`
 * is null when that user is gone. An override's reason (163), null for an ordinary approval and
 * for an override made before reasons were required.
 */
export type Approval = { by: string | null; at: Date; override: boolean; reason: string | null };
