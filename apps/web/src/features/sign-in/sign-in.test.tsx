import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { inLocale } from "@/test/intl";

// The server action module reads request headers; the form only needs a reference to it.
vi.mock("./actions", () => ({ signInFromForm: vi.fn(), ssoFromForm: vi.fn() }));

const { SignInForm } = await import("./SignInForm");
const { hostCommand } = await import("@/server/runtime");

const CLONE = hostCommand("reset-root-password", {});
const { SignInPage } = await import("./SignInPage");
const { ProviderButtons } = await import("./ProviderButtons");

describe("SignInPage", () => {
  it("renders the card, the form and the CLI panel from the mock", () => {
    const html = renderToStaticMarkup(<SignInPage resetCommand={CLONE} next="/items" />);
    for (const text of [
      "Sign in to Ronne AI Marketplace",
      "Use your email and password",
      ">Email<",
      ">Password<",
      "Remember me (30 days)",
      "Forgot?",
      "Ask a root to reset your password in Users",
      "pnpm run reset-root-password",
      // 105: a lost phone goes the same way.
      "A lost authenticator, and its backup codes, is reset the same way",
      "Use rmk from the terminal",
      "rmk login",
      "--token &lt;token&gt;",
      "rmk whoami",
      'href="/account/tokens"',
    ]) {
      expect(html, text).toContain(text);
    }
    // Emails only: there are no usernames.
    expect(html).not.toContain("Username");
  });

  it("posts the next path, with the right autocomplete hints", () => {
    const html = renderToStaticMarkup(<SignInForm resetCommand={CLONE} next="/items?tab=mine" />);
    expect(html).toContain('name="next" value="/items?tab=mine"');
    // HTML attribute names aren't case-sensitive; React writes autoComplete as is.
    expect(html).toMatch(/autocomplete="username"/i);
    expect(html).toMatch(/autocomplete="current-password"/i);
    expect(html).toContain('name="remember"');
    expect(html).not.toContain("ERR:");
  });
});

describe("the sign-in layout (157)", () => {
  it("is the auth shell with the two tabs, the brand panel and the language switch", () => {
    const html = renderToStaticMarkup(<SignInPage resetCommand={CLONE} next="/" />);
    expect(html).toContain("Your team&#x27;s AI capabilities, curated in one place");
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>Account sign in</);
    expect(html).toMatch(/role="tab"[^>]*aria-selected="false"[^>]*>Terminal \(rmk\)</);
    expect(html).toContain("Português");
    // Nothing the mock invented: no status, no user count, no company.
    for (const text of ["Operational", "42,000", "Technologies Inc"]) {
      expect(html).not.toContain(text);
    }
  });
});

describe("SignInForm errors", () => {
  it("shows the generic error and keeps the email, never the password", () => {
    const html = renderToStaticMarkup(
      <SignInForm
        resetCommand={CLONE}
        next="/"
        initial={{ error: "invalid_credentials", email: "a@example.com" }}
      />,
    );
    expect(html).toContain("ERR:");
    expect(html).toContain("Email or password is wrong");
    expect(html).toContain('value="a@example.com"');
    expect(html).toContain('aria-invalid="true"');
  });

  it("shows the rate-limit message", () => {
    const html = renderToStaticMarkup(
      <SignInForm resetCommand={CLONE} next="/" initial={{ error: "rate_limited" }} />,
    );
    expect(html).toContain("Too many attempts, wait a minute");
  });

  it("fills in the email and says the instance is set up, after the web setup", () => {
    const html = renderToStaticMarkup(
      <SignInPage resetCommand={CLONE} next="/" email="root@example.com" setupDone />,
    );
    expect(html).toContain('value="root@example.com"');
    expect(html).toContain("Ronne AI Marketplace is set up");
    expect(renderToStaticMarkup(<SignInPage resetCommand={CLONE} next="/" />)).not.toContain(
      "is set up",
    );
  });

  it("says where to get rmk, and puts this instance's URL in the login commands", () => {
    const html = renderToStaticMarkup(
      <SignInPage resetCommand={CLONE} next="/" registry="https://ronne.example" />,
    );
    expect(html).not.toContain("npm yet");
    expect(html).toContain("npm install --global @ronneai/rmk<");
    expect(html).toContain('href="https://github.com/ronneai/ronne-marketplace#the-rmk-cli"');
    expect(html).toContain("rmk login --registry https://ronne.example<");
    expect(html).toContain("rmk login --registry https://ronne.example --token &lt;token&gt;");
    // 107: the fourth line, for company sign-in and two-factor.
    expect(html).toContain("rmk login --registry https://ronne.example --web<");
    expect(html).toContain("Signed up with your company, or using two-factor sign-in?");
    expect(renderToStaticMarkup(<SignInPage resetCommand={CLONE} next="/" />)).toContain(
      "rmk login --registry &lt;url&gt;<",
    );
  });
});

describe("ForgotPassword (#147)", () => {
  it.each([
    ["npm", "rmk-server reset-root-password"],
    ["docker", "docker compose exec web pnpm run reset-root-password"],
    [undefined, "pnpm run reset-root-password"],
  ])("names the command for the %s install, and links to Root accounts", (runtime, command) => {
    const html = renderToStaticMarkup(
      <SignInPage
        next="/"
        resetCommand={hostCommand("reset-root-password", { RONNE_RUNTIME: runtime })}
      />,
    );
    expect(html).toContain(`<code class="font-mono break-words text-fg">${command}</code>`);
    // One command, never another install's.
    expect(html.match(/reset-root-password/g)).toHaveLength(1);
    expect(html).toContain('href="https://www.ronne.ai/en/marketplace/docs/install#root"');
    expect(html).toContain("Root accounts");
  });

  it("is a native <details>, so it opens without JavaScript", () => {
    const html = renderToStaticMarkup(<SignInForm resetCommand={CLONE} next="/" />);
    expect(html).toMatch(/<details[^>]*><summary[^>]*>Forgot\?<\/summary>/);
  });
});

describe("signing in with an identity provider (106)", () => {
  const providers = [
    { id: "acme", name: "Acme SSO" },
    { id: "okta", name: "Okta" },
  ];

  it("shows a Continue with button for each provider that's on, under the password form, carrying next", () => {
    const html = renderToStaticMarkup(
      <SignInPage resetCommand={CLONE} next="/items" providers={providers} />,
    );
    expect(html).toContain("Continue with Acme SSO");
    expect(html).toContain("Continue with Okta");
    expect(html).toContain('name="provider" value="acme"');
    expect(html).toContain('name="next" value="/items"');
    expect(html.indexOf(">Password<")).toBeLessThan(html.indexOf("Continue with Acme SSO"));
    expect(html).not.toContain("Use your password (root)");
    // 44px tall on a touch screen.
    expect(html).toMatch(
      /pointer-coarse:h-11[^"]*w-full"[^>]*>(<svg.*?<\/svg>)?Continue with Acme SSO/,
    );
  });

  it("puts the vendor's mark on a provider's button, chosen by its preset (157)", () => {
    const html = renderToStaticMarkup(
      <SignInPage
        resetCommand={CLONE}
        next="/"
        providers={[
          { id: "ms", name: "Microsoft Entra ID", preset: "entra" },
          { id: "g", name: "Google Workspace", preset: "google" },
          { id: "o", name: "Okta", preset: "okta" },
        ]}
      />,
    );
    // The four Microsoft squares, the Google G's red, and the neutral key for the rest.
    expect(html).toContain("fill-(--mark-ms-red)");
    expect(html).toContain("fill-(--mark-g-red)");
    expect(html).toContain("lucide-key-round");
  });

  it("with Root only, puts the buttons first and the password form behind Use your password (root)", () => {
    const html = renderToStaticMarkup(
      <SignInPage resetCommand={CLONE} next="/" providers={providers} rootOnly />,
    );
    expect(html.indexOf("Continue with Acme SSO")).toBeLessThan(
      html.indexOf("Use your password (root)"),
    );
    expect(html).toMatch(
      /<details[^>]*>\s*<summary[^>]*>Use your password \(root\)<\/summary>[\s\S]*>Password</,
    );
    expect(html).toContain("Use your company&#x27;s sign-in");
  });

  it("shows the password form to everyone when no provider is on, whatever the policy", () => {
    const html = renderToStaticMarkup(
      <SignInPage resetCommand={CLONE} next="/" providers={[]} rootOnly />,
    );
    expect(html).not.toContain("Use your password (root)");
    expect(html).toContain(">Password<");
    expect(html).toContain("Use your email and password");
  });

  it("says why a provider sign-in came back, in plain words, and one answer for disabled and unknown", () => {
    const say = (error: string) =>
      renderToStaticMarkup(
        <SignInPage resetCommand={CLONE} next="/" providers={providers} ssoError={error} />,
      );
    expect(say("provider_error")).toContain(
      "That provider didn&#x27;t answer. Try again, or use your password.",
    );
    expect(say("unverified_email")).toContain("didn&#x27;t say your email is verified");
    expect(say("expired")).toContain("took too long");
    const disabled = say("disabled").match(/ERR:<\/span>([^<]*)/)?.[1];
    const unknown = say("not_allowed").match(/ERR:<\/span>([^<]*)/)?.[1];
    expect(disabled).toBeTruthy();
    expect(disabled).toBe(unknown);
    // Only known codes: nothing from Object's prototype either.
    for (const odd of ["<script>", "constructor", "__proto__", "toString", "DISABLED"])
      expect(say(odd), odd).not.toContain("ERR:");
  });
});

describe("the social providers' brand buttons (192)", () => {
  const providers = [
    { id: "acme", name: "Acme SSO", preset: "okta" },
    { id: "google", name: "Google", preset: "google-account" },
    { id: "linkedin", name: "LinkedIn", preset: "linkedin" },
  ];
  const page = (locale: "en" | "pt" | "fr" = "en") =>
    inLocale(locale, () =>
      renderToStaticMarkup(<SignInPage resetCommand={CLONE} next="/" providers={providers} />),
    );
  const button = (html: string, brand: string) =>
    new RegExp(`<button[^>]*data-brand="${brand}"[^>]*>`).exec(html)?.[0] ?? "";

  it("shows Google's and LinkedIn's own buttons together under Or continue with", () => {
    const html = page();
    expect(html).toContain("Or continue with");
    expect(html).toContain("Sign in with Google");
    expect(html).toContain("Sign in with LinkedIn");
    // The company provider keeps its 157 button and mark.
    expect(html).toContain("Continue with Acme SSO");
    expect(html.indexOf("Acme SSO")).toBeLessThan(html.indexOf("Sign in with Google"));
  });

  it("gives both buttons the same size, 44px on a coarse pointer, and loads no vendor script", () => {
    const html = page();
    for (const brand of ["google", "linkedin"]) {
      const tag = button(html, brand);
      expect(tag, brand).toContain("h-10");
      expect(tag, brand).toContain("pointer-coarse:h-11");
      expect(tag, brand).toContain("w-full");
    }
    // No script from a vendor (React's own inline form script is the only one).
    expect(html).not.toMatch(
      /<script[^>]*\ssrc=|accounts\.google\.com\/gsi|platform\.linkedin\.com/,
    );
  });

  it("draws each brand from its own tokens, defined for the light and the dark theme", () => {
    const html = page();
    expect(button(html, "google")).toContain("bg-(--brand-google-fill)");
    expect(button(html, "google")).toContain("border-(--brand-google-stroke)");
    expect(button(html, "google")).toContain("font-[family-name:var(--font-google-sans)]");
    expect(button(html, "linkedin")).toContain("bg-(--brand-linkedin-fill)");
    const tokens = readFileSync(new URL("../../app/tokens.css", import.meta.url), "utf8");
    const light = tokens.slice(0, tokens.indexOf('[data-theme="dark"]'));
    const dark = tokens.slice(tokens.indexOf('[data-theme="dark"]'));
    // Google's own values for each theme (its branding guidelines).
    expect(light).toMatch(
      /--brand-google-fill: #ffffff;[\s\S]*--brand-google-stroke: #747775;[\s\S]*--brand-google-text: #1f1f1f;/,
    );
    expect(dark).toMatch(
      /--brand-google-fill: #131314;[\s\S]*--brand-google-stroke: #8e918f;[\s\S]*--brand-google-text: #e3e3e3;/,
    );
    expect(light).toContain("--brand-linkedin-fill: #0a66c2;");
    expect(dark).toContain("--brand-linkedin-fill: #0a66c2;");
  });

  it.each([
    ["en", "Sign in with Google", "Sign in with LinkedIn", "Or continue with"],
    [
      "pt",
      "Fazer login com o Google",
      "Sign in with LinkedIn (entrar com o LinkedIn)",
      "Ou continue com",
    ],
    [
      "fr",
      "Se connecter avec Google",
      "Sign in with LinkedIn (se connecter avec LinkedIn)",
      "Ou continuer avec",
    ],
  ] as const)("names both buttons in %s", (locale, google, linkedin, or) => {
    const html = page(locale);
    expect(html).toContain(google);
    expect(button(html, "linkedin")).toContain(`aria-label="${linkedin}"`);
    expect(html).toContain(or);
    // LinkedIn's visible words stay its own, in English.
    expect(html).toContain('<span lang="en">Sign in with LinkedIn</span>');
  });

  it.each([
    ["en", "Sign up with Google", "Sign up with LinkedIn"],
    ["pt", "Inscrever-se com o Google", "Sign up with LinkedIn (criar conta com o LinkedIn)"],
    ["fr", "S’inscrire avec Google", "Sign up with LinkedIn (s’inscrire avec LinkedIn)"],
  ] as const)(
    "words them Sign up with … on the sign-up page, in %s",
    (locale, google, linkedin) => {
      const html = inLocale(locale, () =>
        renderToStaticMarkup(
          <ProviderButtons providers={providers.slice(1)} next="/" mode="sign_up" />,
        ),
      );
      expect(html).toContain(google);
      expect(html).toContain(`aria-label="${linkedin}"`);
      expect(html).toContain('<span lang="en">Sign up with LinkedIn</span>');
      // The same brand buttons as on the sign-in page, so the same tokens in both themes.
      expect(html).toContain("bg-(--brand-google-fill)");
      expect(html).toContain("bg-(--brand-linkedin-fill)");
    },
  );

  it("keeps the spoken name holding the visible words in every language (WCAG 2.5.3)", () => {
    for (const locale of ["en", "pt", "fr"] as const) {
      const html = page(locale);
      expect(button(html, "linkedin"), locale).toMatch(/aria-label="Sign in with LinkedIn/);
    }
  });
});

describe("the sign-in page's two kinds of provider (192)", () => {
  const both = [
    { id: "acme", name: "Acme SSO", preset: "okta" },
    { id: "google", name: "Google", preset: "google-account" },
  ];
  it.each([
    ["en", "With your organization", "Or continue with"],
    ["pt", "Com a sua organização", "Ou continue com"],
    ["fr", "Avec votre organisation", "Ou continuer avec"],
  ] as const)(
    "heads the organization's and the social ones, in %s",
    (locale, organization, social) => {
      const html = inLocale(locale, () =>
        renderToStaticMarkup(<SignInPage resetCommand={CLONE} next="/" providers={both} />),
      );
      expect(html).toContain(organization);
      expect(html.indexOf(organization)).toBeLessThan(html.indexOf("Acme SSO"));
      expect(html.indexOf("Acme SSO")).toBeLessThan(html.lastIndexOf(social));
      // Once, over the social group only: never over the organization's too.
      expect(html.split(social).length - 1).toBe(1);
    },
  );

  it("heads nothing with only one kind", () => {
    const company = renderToStaticMarkup(
      <SignInPage resetCommand={CLONE} next="/" providers={both.slice(0, 1)} />,
    );
    expect(company).not.toContain("With your organization");
    expect(company).not.toContain("Or continue with");
    const social = renderToStaticMarkup(
      <SignInPage resetCommand={CLONE} next="/" providers={both.slice(1)} />,
    );
    expect(social).not.toContain("With your organization");
    expect(social).toContain("Or continue with");
  });

  it.each([
    ["en", "An account already uses this address."],
    ["pt", "Uma conta já usa este endereço."],
    ["fr", "Un compte utilise déjà cette adresse."],
  ] as const)("says to link first, in %s", (locale, text) => {
    const html = inLocale(locale, () =>
      renderToStaticMarkup(
        <SignInPage resetCommand={CLONE} next="/" providers={both} ssoError="link_first" />,
      ),
    );
    expect(html).toContain(text);
  });
});
