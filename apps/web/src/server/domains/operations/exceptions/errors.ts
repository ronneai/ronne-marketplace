import { MESSAGE_FOR_PEOPLE } from "../../../log/message-for-people";

/** Errors the operations domain raises (feature 202). Pages turn them into words. */
export class OperationsError extends Error {
  override readonly name: string = "OperationsError";
  readonly [MESSAGE_FOR_PEOPLE] = true;

  constructor(message: string) {
    super(message);
  }
}

/** Too many reads of the System page from one person in the minute. */
export class SystemStatusLimitError extends OperationsError {
  override readonly name: string = "SystemStatusLimitError";
  constructor(
    readonly max: number,
    readonly retryAfterSeconds: number,
  ) {
    super(`The System page can be read ${max} times a minute. Try again in a moment.`);
  }
}
