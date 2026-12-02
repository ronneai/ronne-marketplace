import { MESSAGE_FOR_PEOPLE } from "../../../log/message-for-people";

/** Errors the search domain raises (feature 142). */
export class SearchError extends Error {
  override readonly name: string = "SearchError";
  // Its messages are for people: the logs write its name and code only, never the query.
  readonly [MESSAGE_FOR_PEOPLE] = true;
}

/** A query longer than the search takes. */
export class InvalidSearchError extends SearchError {
  override readonly name: string = "InvalidSearchError";
  constructor(readonly max: number) {
    super(`A search can be at most ${max} characters.`);
  }
}
