/** A session as the services see it: never its token. */
export type SessionRef = { userId: string; sessionId: string };

/** What the session services need from the auth library. Implemented with Better Auth in better-auth-session-store.ts. */
export interface SessionStore {
  /** The request's session, or null when there's no valid session. */
  currentSession(headers: Headers): Promise<SessionRef | null>;
  /**
   * Checks the password and starts a session. Returns the response headers (with Set-Cookie) and
   * the new session; or, for someone with two-factor on (105), no session yet but a challenge (its
   * cookie in the headers) for the second step; or null when the email and password don't match
   * an active user.
   */
  signIn(
    headers: Headers,
    credentials: { email: string; password: string; rememberMe: boolean },
  ): Promise<
    { headers: Headers; session: SessionRef } | { headers: Headers; challenge: true } | null
  >;
  /**
   * Opens a session for a user an identity provider's sign-in decided on (106). Returns the
   * response headers (with Set-Cookie) and the session, or null when the user can't sign in
   * (disabled meanwhile: the session hook refuses it). With `twoFactor` (a social provider, 192)
   * and two-factor on for the account, no session: the second step's challenge instead (its
   * cookie in the headers), as after a password.
   */
  startSession(
    headers: Headers,
    userId: string,
    options?: { twoFactor: boolean; provider: string },
  ): Promise<
    { headers: Headers; session: SessionRef } | { headers: Headers; challenge: true } | null
  >;
  /** Ends the request's session. */
  signOut(headers: Headers): Promise<void>;
  /**
   * Changes the password of the request's user and ends their other sessions. Returns false when
   * the current password is wrong (or changed while it ran), `signed_out` when the request's session
   * ended before the write, `changed_signed_out` when it ended after it: the change stands (200).
   */
  changePassword(
    headers: Headers,
    current: string,
    next: string,
  ): Promise<boolean | "signed_out" | "changed_signed_out">;
}
