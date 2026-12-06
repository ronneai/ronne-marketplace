import { NAME_PROBLEM_MESSAGES, type NameProblem } from "@ronneai/core";
import { MESSAGE_FOR_PEOPLE } from "../../../log/message-for-people";

/** Errors the items domain raises. Pages turn them into `ERR:` lines. */
export class ItemsError extends Error {
  override readonly name: string = "ItemsError";
  // Its messages are for people and may name items: the logs write its name and code only.
  readonly [MESSAGE_FOR_PEOPLE] = true;

  constructor(message: string) {
    super(message);
  }
}

export class InvalidScopeNameError extends ItemsError {
  override readonly name: string = "InvalidScopeNameError";
  constructor(readonly problem: NameProblem) {
    super(`That scope name won't work. ${NAME_PROBLEM_MESSAGES[problem]}`);
  }
}

export class InvalidScopeDescriptionError extends ItemsError {
  override readonly name: string = "InvalidScopeDescriptionError";
  constructor() {
    super("A scope's description needs 1 to 300 characters.");
  }
}

export class ScopeNameTakenError extends ItemsError {
  override readonly name: string = "ScopeNameTakenError";
  constructor(readonly scopeName: string) {
    super(`The scope @${scopeName} already exists.`);
  }
}

/** The workspace chosen for a new scope doesn't exist (feature 090). */
export class ScopeWorkspaceNotFoundError extends ItemsError {
  override readonly name: string = "ScopeWorkspaceNotFoundError";
  constructor() {
    super("That workspace doesn't exist.");
  }
}

export class ScopeNotFoundError extends ItemsError {
  override readonly name: string = "ScopeNotFoundError";
  constructor() {
    super("That scope doesn't exist.");
  }
}

/** No published item by that name: never released, or a mistyped name. */
export class ItemNotFoundError extends ItemsError {
  override readonly name: string = "ItemNotFoundError";
  constructor(readonly itemName: string) {
    super(`${itemName} isn't a published item.`);
  }
}

export class VersionNotFoundError extends ItemsError {
  override readonly name: string = "VersionNotFoundError";
  constructor(
    readonly itemName: string,
    readonly version: string,
  ) {
    super(`${itemName} has no version ${version}.`);
  }
}

/** A tag change the rules refuse (version-rules.ts), with the rule's own sentence. */
export class TagRuleError extends ItemsError {
  override readonly name: string = "TagRuleError";
  /** The rule as a code and its values, for the web app's sentence (131). */
  readonly code: string;
  readonly tag: string;
  readonly version: string;
  readonly max: number;
  constructor(rule: { message: string; code: string; tag: string; version: string; max: number }) {
    super(rule.message);
    this.code = rule.code;
    this.tag = rule.tag;
    this.version = rule.version;
    this.max = rule.max;
  }
}

export class VersionMessageError extends ItemsError {
  override readonly name: string = "VersionMessageError";
  constructor(
    /** Which message: a deprecation's or a yank's (131: the web app's select). */
    readonly what: "deprecate" | "yank",
  ) {
    super(
      `${what === "deprecate" ? "A deprecation message" : "A yank reason"} needs 1 to 300 characters.`,
    );
  }
}

/** A version's stored artifact is missing, or doesn't match its checksum (019). */
export class ArtifactUnavailableError extends ItemsError {
  override readonly name: string = "ArtifactUnavailableError";
  constructor(
    readonly itemName: string,
    readonly version: string,
  ) {
    super(
      `The package of ${itemName} ${version} can't be served right now. Ask root to check the storage.`,
    );
  }
}

/**
 * Unyanking a version that depends on an item in a private workspace other than its own (093):
 * it would be installable again with a dependency people outside that workspace can't get.
 */
export class VersionDependsOnPrivateError extends ItemsError {
  override readonly name: string = "VersionDependsOnPrivateError";
  constructor(
    readonly version: string,
    readonly dependency: string,
  ) {
    super(
      `${version} depends on ${dependency}, which is in a private workspace now, so it stays yanked.`,
    );
  }
}

/** Too many searches with words in a minute (210): the API answers 429 with `retry-after`. */
export class SearchRateLimitedError extends ItemsError {
  override readonly name: string = "SearchRateLimitedError";
  constructor(readonly retryAfterSeconds: number) {
    super("Too many searches. Try again in a minute.");
  }
}
