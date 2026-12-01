import { ProviderFlowError, ProviderSecretUnreadableError } from "../exceptions/errors";
import type { VerifiedIdentity } from "../models/auth-provider-type";
import type { IdentityProvider } from "../models/identity-provider";
import type { AppAuth } from "../repositories/auth-instance";
import { betterAuthSessionStore } from "../repositories/better-auth-session-store";
import { kyselyIdentityProviderRepository } from "../repositories/kysely-identity-provider-repository";
import { kyselySignInMethodsRepository } from "../repositories/kysely-sign-in-methods-repository";
import { linkProvider } from "../services/sign-in-methods";

/** Account › Sign-in methods (192), where link mode comes back to. */
export const SIGN_IN_METHODS_PATH = "/account/sign-in-methods";

const back = (query: Record<string, string>) =>
  `${SIGN_IN_METHODS_PATH}?${new URLSearchParams(query)}`;

/**
 * The callback in link mode (192): only in the browser of the account that started it (its
 * session is the one in the state), the provider's answer verified like a sign-in's, then its
 * subject attached to that account whatever its email. Nobody is signed in. Returns where to go.
 */
export const finishLink = async (input: {
  app: AppAuth;
  headers: Headers;
  /** The provider, or null when it's gone or off since the start. */
  provider: IdentityProvider | null;
  userId: string;
  run: () => Promise<VerifiedIdentity>;
  ip: string | null;
  now: Date;
}): Promise<string> => {
  const { app, provider } = input;
  if (!provider) return back({ error: "unavailable" });
  // Every answer names the provider, so the page can say which.
  const answer = (query: Record<string, string>) => back({ ...query, provider: provider.id });
  const current = await betterAuthSessionStore(app.auth).currentSession(input.headers);
  if (!current || current.userId !== input.userId) return answer({ error: "expired" });
  let identity: VerifiedIdentity;
  try {
    identity = await input.run();
  } catch (error) {
    const providers = kyselyIdentityProviderRepository(app.db, app.dialect);
    if (error instanceof ProviderSecretUnreadableError) {
      await providers.recordFailure(provider.id, "secret_unreadable", input.now);
      return answer({ error: "provider_error" });
    }
    if (!(error instanceof ProviderFlowError)) throw error;
    await providers.recordFailure(provider.id, error.reason, input.now);
    return answer({ error: "provider_error" });
  }
  const result = await linkProvider(
    kyselySignInMethodsRepository(app.db, app.dialect),
    input.userId,
    { id: provider.id, name: provider.name, preset: provider.preset },
    identity.subject,
    { ip: input.ip, now: input.now },
  );
  return result.ok ? back({ linked: provider.id }) : answer({ error: result.error });
};
