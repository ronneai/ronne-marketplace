import type { RepositoryItem } from "@ronneai/core/read";
import type { LicenceExpression } from "../licences/expression";
import type { LicenceFinding, SetAside } from "../licences/find-licence";

/**
 * One item of an import source's stored listing (201): what 154's reader found at the commit read,
 * with its licence as the files say it. Whether it can be imported isn't kept: it's worked out from
 * root's licence list each time the listing is shown, so a change to the list shows at once.
 */
export type ListedItem = {
  /** 154's key: its type, path and MCP server name. */
  key: string;
  type: RepositoryItem["type"];
  format: RepositoryItem["format"];
  /** Its path from the repository's root. */
  path: string;
  plugin: string | null;
  /** Where the reader found it (154's `foundBy`); absent from listings read before it was kept. */
  foundBy?: string;
  /** The name the source gives it, as an item name. */
  name: string;
  /** The source gives it no description: the person writes one when importing it (053). */
  needsDescription: boolean;
  /**
   * The sha256 of its own files (154's `item_imports` keeps it too): an imported item whose
   * fingerprint differs from the listing's *Update available*.
   */
  fingerprint: string;
  licence: {
    from: LicenceFinding["from"];
    expression: LicenceExpression | null;
    unknown: LicenceFinding["unknown"];
    /** The sha256 of the licence file the draft would keep, if any. */
    sha256: string | null;
    setAside: SetAside;
  };
};

/**
 * Why a source's last read failed (201), kept as a code the page says in the person's language:
 * 154's fetch reasons, a host off root's list, a token that can't be opened, or an address the
 * address checks refuse now.
 */
export const SOURCE_READ_ERRORS = [
  "refused",
  "notFound",
  "unreachable",
  "protocol",
  "tooLarge",
  "hostNotListed",
  "token",
  "address",
] as const;
export type SourceReadError = (typeof SOURCE_READ_ERRORS)[number];

/** An import source's stored listing (201). */
export type SourceListing = {
  repositoryId: string;
  /** The last read that worked: null until one has. */
  commit: string | null;
  readAt: Date | null;
  readBy: string | null;
  items: ListedItem[] | null;
  /** The last read that failed, cleared by the next that works. */
  lastError: SourceReadError | null;
  lastErrorAt: Date | null;
};

/** What a read was of: the repository as it was when the read began (152's fields). */
export type ReadFor = { url: string; hostKind: string; branch: string };
