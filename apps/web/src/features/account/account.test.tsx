import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  changePassword: vi.fn(),
  signOut: vi.fn(),
  setLocale: vi.fn(),
}));
const jar = vi.hoisted(() => ({ set: vi.fn(), delete: vi.fn() }));
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("@/server/domains/identity/actions/session", () => session);
const methodsActions = vi.hoisted(() => ({
  SIGN_IN_METHODS_PATH: "/account/sign-in-methods",
  startProviderLink: vi.fn(),
  unlinkFromAccount: vi.fn(),
}));
vi.mock("@/server/domains/identity/actions/sign-in-methods", () => methodsActions);
vi.mock("@/features/sign-in/actions", () => ({ ssoFromForm: vi.fn() }));
vi.mock("@/server/http/request-headers", () => ({ requestHeaders: async () => new Headers() }));
vi.mock("next/navigation", () => navigation);
vi.mock("next/headers", () => ({ cookies: async () => jar }));
vi.mock("next/cache", () => cache);

const { changePasswordFromForm, setLanguageFromForm, signOutFromMenu } = await import("./actions");
const { ChangePasswordForm } = await import("./ChangePasswordForm");
const { linkProviderFromForm, unlinkProviderFromForm } = await import("./actions");
const { SignInMethodsSection } = await import("./SignInMethodsSection");

const form = (current: string, next: string, confirm = next) => {
  const data = new FormData();
  data.set("current", current);
  data.set("next", next);
  data.set("confirm", confirm);
  return data;
};

beforeEach(() => vi.clearAllMocks());

describe("changePasswordFromForm", () => {
  it("refuses a confirmation that doesn't match, without asking the server", async () => {
    expect(await changePasswordFromForm({}, form("old one", "a", "b"))).toEqual({
      error: "mismatch",
    });
    expect(session.changePassword).not.toHaveBeenCalled();
  });

  it("passes the passwords on and reports the result", async () => {
    session.changePassword.mockResolvedValueOnce({ ok: true, required: false });
    expect(await changePasswordFromForm({}, form("old one", "a new passphrase"))).toEqual({
      changed: true,
    });
    // The box unticked (not sent): the tokens are kept (162).
    expect(session.changePassword).toHaveBeenCalledWith(expect.any(Headers), {
      current: "old one",
      next: "a new passphrase",
      revokeTokens: false,
    });

    session.changePassword.mockResolvedValueOnce({ ok: false, error: "wrong_password" });
    expect(await changePasswordFromForm({}, form("bad", "a new passphrase"))).toEqual({
      error: "wrong_password",
    });
  });

  it("after root's request (128), goes back to the page they were held from, and never off-site", async () => {
    session.changePassword.mockResolvedValue({ ok: true, required: true });
    const data = form("temporary one", "a new passphrase");
    data.set("returnTo", "/items?q=a");
    await expect(changePasswordFromForm({}, data)).rejects.toThrow("redirect:/items?q=a");
    data.set("returnTo", "https://evil.test/");
    await expect(changePasswordFromForm({}, data)).rejects.toThrow("redirect:/");
    data.delete("returnTo");
    await expect(changePasswordFromForm({}, data)).rejects.toThrow("redirect:/");
    session.changePassword.mockReset();
  });

  it("answers the temporary password chosen again as an error on the new field", async () => {
    session.changePassword.mockResolvedValueOnce({ ok: false, error: "same_password" });
    expect(await changePasswordFromForm({}, form("same passphrase", "same passphrase"))).toEqual({
      error: "same_password",
    });
  });

  it("sends someone whose password changed as their session ended to sign in with it (200)", async () => {
    session.changePassword.mockResolvedValueOnce({ ok: true, required: true, signedOut: true });
    await expect(changePasswordFromForm({}, form("x", "a new passphrase"))).rejects.toThrow(
      "redirect:/sign-in?reset=done",
    );
  });

  it("sends someone whose session ended to sign-in", async () => {
    session.changePassword.mockResolvedValueOnce({ ok: false, error: "not_signed_in" });
    await expect(changePasswordFromForm({}, form("x", "a new passphrase"))).rejects.toThrow(
      "redirect:/sign-in",
    );
  });
});

describe("signOutFromMenu", () => {
  it("ends the session and goes to sign-in", async () => {
    await expect(signOutFromMenu()).rejects.toThrow("redirect:/sign-in");
    expect(session.signOut).toHaveBeenCalledOnce();
  });
});

describe("the box that revokes my tokens (162)", () => {
  it("is passed on when ticked", async () => {
    session.changePassword.mockResolvedValueOnce({ ok: true, required: false });
    const data = form("old one", "a new passphrase");
    data.set("revokeTokens", "on");
    await changePasswordFromForm({}, data);
    expect(session.changePassword).toHaveBeenCalledWith(
      expect.any(Headers),
      expect.objectContaining({ revokeTokens: true }),
    );
  });

  it("is on the form, ticked, with what it does", () => {
    const html = renderToStaticMarkup(<ChangePasswordForm />);
    expect(html).toMatch(/<input[^>]*name="revokeTokens"[^>]*checked=""/);
    expect(html).toContain("Also revoke my access tokens");
    expect(html).toContain("rmk and the MCP server stop until you make a new token");
  });

  it("isn't on the page root's request sends people to (128), so their tokens are kept", async () => {
    const held = renderToStaticMarkup(<ChangePasswordForm returnTo="/items" />);
    expect(held).not.toContain('name="revokeTokens"');
    expect(held).not.toContain("Also revoke my access tokens");
    // What that form sends: no box, so revokeTokens is false.
    session.changePassword.mockResolvedValueOnce({ ok: true, required: true });
    const data = form("temporary one", "a new passphrase");
    data.set("returnTo", "/items");
    await expect(changePasswordFromForm({}, data)).rejects.toThrow("redirect:/items");
    expect(session.changePassword).toHaveBeenCalledWith(
      expect.any(Headers),
      expect.objectContaining({ revokeTokens: false }),
    );
  });
});

describe("ChangePasswordForm", () => {
  it("has the three password fields with the right autocomplete hints", () => {
    const html = renderToStaticMarkup(<ChangePasswordForm />);
    for (const label of ["Current password", "New password", "Confirm new password"])
      expect(html).toContain(label);
    expect(html).toMatch(/autocomplete="current-password"/i);
    expect(html.match(/autocomplete="new-password"/gi)).toHaveLength(2);
    expect(html).not.toContain("ERR:");
  });

  it("keeps where they were going when root asked for the change (128)", () => {
    expect(renderToStaticMarkup(<ChangePasswordForm returnTo="/items" />)).toContain(
      'name="returnTo" value="/items"',
    );
    expect(renderToStaticMarkup(<ChangePasswordForm />)).not.toContain("returnTo");
    const same = renderToStaticMarkup(<ChangePasswordForm initial={{ error: "same_password" }} />);
    expect(same).toContain('id="next-error"');
    expect(same).toContain("must be different");
  });

  it("puts each error next to its field", () => {
    const wrong = renderToStaticMarkup(
      <ChangePasswordForm initial={{ error: "wrong_password" }} />,
    );
    expect(wrong).toContain('id="current-error"');
    expect(wrong).toContain("The current password is wrong");
    const mismatch = renderToStaticMarkup(<ChangePasswordForm initial={{ error: "mismatch" }} />);
    expect(mismatch).toContain('id="confirm-error"');
    const limited = renderToStaticMarkup(
      <ChangePasswordForm initial={{ error: "rate_limited" }} />,
    );
    expect(limited).toContain('role="alert"');
    expect(limited).toContain("Too many attempts, wait a minute");
  });

  it("confirms a change", () => {
    const html = renderToStaticMarkup(<ChangePasswordForm initial={{ changed: true }} />);
    expect(html).toContain("Password changed");
    expect(html).toContain("other sessions were signed out");
  });
});

describe("setLanguageFromForm (129)", () => {
  const choose = (language: string) => {
    const data = new FormData();
    data.set("language", language);
    return data;
  };

  it("saves the language on the profile and in the cookie", async () => {
    session.setLocale.mockResolvedValueOnce({ ok: true, locale: "pt" });
    expect(await setLanguageFromForm({}, choose("pt"))).toEqual({ saved: "pt" });
    expect(session.setLocale).toHaveBeenCalledWith(expect.any(Headers), "pt");
    expect(jar.set).toHaveBeenCalledWith(
      "ronne-locale",
      "pt",
      expect.objectContaining({ path: "/", httpOnly: true, sameSite: "lax", maxAge: 31_536_000 }),
    );
    expect(jar.delete).not.toHaveBeenCalled();
    expect(cache.revalidatePath).toHaveBeenCalledWith("/", "layout");
    // And leaves a flash for the layout to say in the new language (138).
    expect(jar.set).toHaveBeenCalledWith(
      "ronne-toast",
      expect.stringContaining('"k":"languageSaved"'),
      expect.objectContaining({ maxAge: 30, sameSite: "lax" }),
    );
  });

  it("Automatic saves nothing on the profile and clears the cookie", async () => {
    session.setLocale.mockResolvedValueOnce({ ok: true, locale: null });
    expect(await setLanguageFromForm({}, choose(""))).toEqual({ saved: "automatic" });
    expect(session.setLocale).toHaveBeenCalledWith(expect.any(Headers), null);
    expect(jar.delete).toHaveBeenCalledWith("ronne-locale");
    // No language cookie; only the flash (138).
    expect(jar.set).not.toHaveBeenCalledWith("ronne-locale", expect.anything(), expect.anything());
    expect(jar.set).toHaveBeenCalledWith(
      "ronne-toast",
      expect.stringContaining('"k":"languageAutomatic"'),
      expect.anything(),
    );
  });

  it("refuses a code that isn't a language, and leaves the cookie alone", async () => {
    session.setLocale.mockResolvedValueOnce({ ok: false, error: "invalid_locale" });
    expect(await setLanguageFromForm({}, choose("es"))).toEqual({ error: "invalid" });
    expect(jar.set).not.toHaveBeenCalled();
    expect(jar.delete).not.toHaveBeenCalled();
    expect(cache.revalidatePath).not.toHaveBeenCalled();
  });

  it("sends someone whose password changed as their session ended to sign in with it (200)", async () => {
    session.changePassword.mockResolvedValueOnce({ ok: true, required: true, signedOut: true });
    await expect(changePasswordFromForm({}, form("x", "a new passphrase"))).rejects.toThrow(
      "redirect:/sign-in?reset=done",
    );
  });

  it("sends someone whose session ended to sign-in", async () => {
    session.setLocale.mockResolvedValueOnce({ ok: false, error: "not_signed_in" });
    await expect(setLanguageFromForm({}, choose("fr"))).rejects.toThrow("redirect:/sign-in");
    expect(jar.set).not.toHaveBeenCalled();
  });
});

describe("Account › Sign-in methods (192)", () => {
  const google = { providerId: "google", name: "Google", preset: "google-account" };
  const methods = (overrides = {}) => ({
    password: true,
    passwordSignsIn: true,
    twoFactor: true,
    fresh: false,
    linked: [
      { ...google, enabled: true, linkedAt: new Date("2026-11-20T10:00:00Z"), canUnlink: true },
    ],
    linkable: [{ providerId: "linkedin", name: "LinkedIn", preset: "linkedin" }],
    names: { google: "Google", linkedin: "LinkedIn" },
    managed: false,
    socialOnly: true,
    ...overrides,
  });
  const none = { linked: null, unlinked: null, error: null, provider: null };

  it("lists the password and each linked provider, and links others after the password and code", () => {
    const html = renderToStaticMarkup(<SignInMethodsSection methods={methods()} outcome={none} />);
    expect(html).toContain("Sign-in methods");
    expect(html).toContain("Password");
    expect(html).toContain("Set.");
    expect(html).toContain("Google");
    expect(html).toContain("Unlink Google");
    expect(html).toContain("Link LinkedIn");
    expect(html).toContain('name="password"');
    expect(html).toContain('name="code"');
  });

  it("disables Unlink on the last way in, and says why", () => {
    const html = renderToStaticMarkup(
      <SignInMethodsSection
        methods={methods({
          password: false,
          passwordSignsIn: false,
          linked: [{ ...google, enabled: true, linkedAt: new Date(), canUnlink: false }],
        })}
        outcome={none}
      />,
    );
    // The attribute itself, not a `disabled:` style class.
    expect(html).toMatch(/<button[^>]*\sdisabled=""[^>]*>Unlink Google/);
    expect(html).toContain("Your only way to sign in");
    // No password and not fresh: sign in again first.
    expect(html).toContain("Sign in again with Google");
    expect(html).not.toContain("Link LinkedIn");
  });

  it("asks root for help when no linked provider can sign them in again", () => {
    const html = renderToStaticMarkup(
      <SignInMethodsSection
        methods={methods({
          password: false,
          passwordSignsIn: false,
          linked: [{ ...google, enabled: false, linkedAt: new Date(), canUnlink: true }],
        })}
        outcome={none}
      />,
    );
    expect(html).toContain("ask your administrator");
    expect(html).not.toContain("Sign in again with");
  });

  it.each([
    [
      "en",
      "Set a password",
      "Set the password",
      "Your password is set.",
      "organization manages this account",
      "The two passwords don't match.",
    ],
    [
      "pt",
      "Definir uma senha",
      "Definir a senha",
      "A sua senha foi definida.",
      "organização gerencia esta conta",
      "As duas senhas não são iguais.",
    ],
    [
      "fr",
      "Définir un mot de passe",
      "Définir le mot de passe",
      "Votre mot de passe est défini.",
      "organisation gère ce compte",
      "Les deux mots de passe ne correspondent pas.",
    ],
  ] as const)(
    "offers a first password, and says how it went, in %s (192)",
    async (locale, title, button, done, managed, mismatch) => {
      const { inLocale } = await import("@/test/intl");
      const fresh = methods({ password: false, passwordSignsIn: false, fresh: true });
      const form = inLocale(locale, () =>
        renderToStaticMarkup(
          <SignInMethodsSection methods={fresh} outcome={{ ...none, passwordSet: true }} />,
        ),
      );
      expect(form).toContain(title);
      expect(form).toContain(button);
      expect(form).toContain('name="confirm"');
      expect(form).toContain(done);
      const refused = inLocale(locale, () =>
        renderToStaticMarkup(
          <SignInMethodsSection methods={fresh} outcome={{ ...none, error: "mismatch" }} />,
        ),
      );
      expect(refused.replaceAll("&#x27;", "'")).toContain(mismatch);
      const company = inLocale(locale, () =>
        renderToStaticMarkup(
          <SignInMethodsSection
            methods={methods({
              password: false,
              passwordSignsIn: false,
              fresh: true,
              managed: true,
            })}
            outcome={none}
          />,
        ),
      );
      expect(company).toContain(managed);
      expect(company).not.toContain('name="confirm"');
    },
  );

  it.each([
    ["en", "Your organization's sign-in protects this account"],
    ["pt", "O login da sua organização protege esta conta"],
    ["fr", "La connexion de votre organisation protège ce compte"],
  ] as const)(
    "offers no first password to a company's account, and says why, in %s (192)",
    async (locale, note) => {
      const { inLocale } = await import("@/test/intl");
      const html = inLocale(locale, () =>
        renderToStaticMarkup(
          <SignInMethodsSection
            methods={methods({
              password: false,
              passwordSignsIn: false,
              fresh: true,
              socialOnly: false,
            })}
            outcome={none}
          />,
        ),
      );
      expect(html.replaceAll("&#x27;", "'")).toContain(note);
      expect(html).not.toContain('name="confirm"');
    },
  );

  it("tells a company's account, signed in a while ago, only to link (192, witness)", () => {
    const html = renderToStaticMarkup(
      <SignInMethodsSection
        methods={methods({
          password: false,
          passwordSignsIn: false,
          fresh: false,
          socialOnly: false,
          managed: false,
        })}
        outcome={none}
      />,
    ).replaceAll("&#x27;", "'");
    expect(html).toContain("Your organization's sign-in protects this account");
    expect(html).not.toContain("set a password");
  });

  it("asks for a fresh sign-in before a first password", () => {
    const html = renderToStaticMarkup(
      <SignInMethodsSection
        methods={methods({ password: false, passwordSignsIn: false })}
        outcome={none}
      />,
    );
    expect(html).toContain("Sign in again with Google");
    expect(html).not.toContain('name="confirm"');
  });

  it("says what the last link did", () => {
    const html = renderToStaticMarkup(
      <SignInMethodsSection
        methods={methods()}
        outcome={{ ...none, error: "linked_to_another", provider: "linkedin" }}
      />,
    );
    expect(html).toContain("That LinkedIn account is linked to someone else’s account here");
  });

  it("names only the instance's own providers, never text from the address", () => {
    const html = renderToStaticMarkup(
      <SignInMethodsSection
        methods={methods()}
        outcome={{ linked: "Evil Corp", unlinked: null, error: "already_linked", provider: "<b>x" }}
      />,
    );
    expect(html).not.toContain("Evil Corp");
    expect(html).not.toContain("&lt;b&gt;x");
    expect(html).toContain("That provider is linked already.");
  });

  it("names nothing for an address value that's a built-in name", () => {
    for (const key of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      const html = renderToStaticMarkup(
        <SignInMethodsSection
          methods={methods()}
          outcome={{ linked: key, unlinked: key, error: "linked_to_another", provider: key }}
        />,
      );
      expect(html, key).not.toContain("account.methods");
      expect(html, key).not.toContain("is linked: you can sign in");
      expect(html, key).toContain("That account at the provider is linked to someone else");
    }
  });

  it("starts the link and sends the browser to the provider with its state cookie", async () => {
    methodsActions.startProviderLink.mockResolvedValueOnce({
      ok: true,
      url: "https://idp.example/authorize",
      cookie: { name: "ronne.sso_state", value: "s", options: {} },
    });
    const data = new FormData();
    data.set("provider", "linkedin");
    data.set("password", "pw");
    data.set("code", "123456");
    await expect(linkProviderFromForm(data)).rejects.toThrow(
      "redirect:https://idp.example/authorize",
    );
    expect(methodsActions.startProviderLink).toHaveBeenCalledWith(expect.any(Headers), {
      provider: "linkedin",
      password: "pw",
      code: "123456",
    });
    expect(jar.set).toHaveBeenCalledWith("ronne.sso_state", "s", {});
  });

  it("comes back with the refusal when the link can't start, or the unlink is refused", async () => {
    methodsActions.startProviderLink.mockResolvedValueOnce({ ok: false, error: "wrong_password" });
    const data = new FormData();
    data.set("provider", "linkedin");
    await expect(linkProviderFromForm(data)).rejects.toThrow(
      "redirect:/account/sign-in-methods?error=wrong_password&provider=linkedin",
    );
    methodsActions.unlinkFromAccount.mockResolvedValueOnce({ ok: false, error: "last_way" });
    data.set("provider", "google");
    await expect(unlinkProviderFromForm(data)).rejects.toThrow(
      "redirect:/account/sign-in-methods?error=last_way&provider=google",
    );
  });
});
