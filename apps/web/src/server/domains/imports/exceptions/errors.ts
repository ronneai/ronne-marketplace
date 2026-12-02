import { MESSAGE_FOR_PEOPLE } from "../../../log/message-for-people";

/** Errors imports raise (154). Pages turn them into `ERR:` lines. */
export class ImportError extends Error {
  override readonly name: string = "ImportError";
  // Its messages are for people: the logs write its name and code only.
  readonly [MESSAGE_FOR_PEOPLE] = true;
}

/** Root hasn't turned imports on (Admin › Settings › Imports). */
export class ImportsOffError extends ImportError {
  override readonly name: string = "ImportsOffError";
  constructor() {
    super("Imports are off on this instance: ask root to turn them on.");
  }
}

/** Who may import doesn't include this person, in this scope's workspace or in any. */
export class ImportNotAllowedError extends ImportError {
  override readonly name: string = "ImportNotAllowedError";
  constructor() {
    super("You can't import into this scope: ask root who may import.");
  }
}

/** The repository's host isn't on root's list (decision 5): never fetched. */
export class ImportHostNotListedError extends ImportError {
  override readonly name: string = "ImportHostNotListedError";
  constructor(readonly host: string) {
    super(`Imports can't fetch from ${host}: ask root to add it under Imports.`);
  }
}

/** A path inside the repository that leaves it (`..`). */
export class ImportPathInvalidError extends ImportError {
  override readonly name: string = "ImportPathInvalidError";
  constructor() {
    super("The path is a folder inside the repository, such as skills/pdf.");
  }
}

/** A linked git repository that isn't one to read from (152's `push` use). */
export class ImportRepositoryNotReadableError extends ImportError {
  override readonly name: string = "ImportRepositoryNotReadableError";
  constructor() {
    super("That repository is linked for pushing only: ask root to allow reading from it.");
  }
}

const FETCH_REASONS = {
  refused: "refused",
  "not found": "notFound",
  unreachable: "unreachable",
  "other origin": "protocol",
  "too large": "tooLarge",
  "not fast-forward": "protocol",
  protocol: "protocol",
} as const;

/** The repository couldn't be read: refused, not found, unreachable, or over the limits. */
export class ImportFetchFailedError extends ImportError {
  override readonly name: string = "ImportFetchFailedError";
  readonly reason: (typeof FETCH_REASONS)[keyof typeof FETCH_REASONS];
  constructor(problem: keyof typeof FETCH_REASONS) {
    const reason = FETCH_REASONS[problem];
    super(
      reason === "notFound"
        ? "Couldn't read this repository: it, or the branch, tag or commit, wasn't found. If it's private, ask root to add it under Git repositories."
        : reason === "refused"
          ? "Couldn't read this repository: the host refused. If it's private, ask root to add it under Git repositories."
          : reason === "tooLarge"
            ? "This repository is over the limits: at most 5,000 files and 50 MiB."
            : reason === "unreachable"
              ? "Couldn't reach the repository's host. Try again later."
              : "The host didn't answer as a git server does.",
    );
    this.reason = reason;
  }
}

/** The branch moved since the person looked: what they chose may not be what's there now. */
export class ImportSourceChangedError extends ImportError {
  override readonly name: string = "ImportSourceChangedError";
  constructor() {
    super("The repository changed since you looked: look again, then import.");
  }
}

/** An item the person chose that isn't in the repository, or can't be imported as it is. */
export class ImportItemRefusedError extends ImportError {
  override readonly name: string = "ImportItemRefusedError";
  constructor(
    readonly item: string,
    readonly reason: "missing" | "licence" | "unreadable" | "description",
  ) {
    super(
      reason === "missing"
        ? `${item} isn't in the repository any more.`
        : reason === "licence"
          ? `${item} has no licence this instance accepts.`
          : reason === "description"
            ? `${item} has no description: write one to import it.`
            : `${item} can't be read as an item.`,
    );
  }
}

/** More imports, or looks at a repository, than a person may make in an hour (154). */
export class ImportRateLimitedError extends ImportError {
  override readonly name: string = "ImportRateLimitedError";
  constructor(readonly limit: "imports" | "previews" = "imports") {
    super(
      limit === "previews"
        ? "Too many looks at repositories: at most 60 an hour. Wait, then try again."
        : "Too many imports: at most 20 an hour. Wait, then try again.",
    );
  }
}

/** A permission note, for an item without a licence on the list, is root's alone (decision 3). */
export class ImportPermissionRefusedError extends ImportError {
  override readonly name: string = "ImportPermissionRefusedError";
  constructor(readonly reason: "notRoot" | "notesOff" | "notImported") {
    super(
      reason === "notRoot"
        ? "Only root can import an item without a licence on this instance's list, with a permission note."
        : reason === "notesOff"
          ? "Permission notes are off on this instance: root can turn them on under Imports."
          : "That draft wasn't imported with a permission note.",
    );
  }
}

/** A field of the permission note that can't be saved as typed. */
export class InvalidImportPermissionError extends ImportError {
  override readonly name: string = "InvalidImportPermissionError";
  constructor(readonly field: "from" | "how" | "text" | "url" | "proof" | "confirmed") {
    super(
      field === "confirmed"
        ? "Confirm you have permission to copy and distribute this content in this instance."
        : field === "proof"
          ? "The proof is a PDF, an image or a text file, at most 5 MiB."
          : field === "url"
            ? "The link is an https:// address without a user name."
            : field === "how"
              ? "Choose how the permission was given: by email, a written agreement or a public statement."
              : field === "text"
                ? "Paste the permission's text, 5,000 characters at most."
                : "Say who gave the permission, on one line, 200 characters at most.",
    );
  }
}

/**
 * Not one of root's repositories to read from (201): it never existed, was deleted, or is linked
 * for pushing only. The same answer for each, so it says nothing about which.
 */
export class ImportSourceNotFoundError extends ImportError {
  override readonly name: string = "ImportSourceNotFoundError";
  constructor() {
    super("Not a source: root hasn't linked that repository for reading.");
  }
}
