import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Panel } from "@/components/ui/Panel";
import { TabLinks } from "@/components/ui/TabLinks";
import {
  type ProviderRow,
  providerMailReady,
  providerRows,
} from "@/server/domains/identity/actions/identity-providers";
import {
  hasUsableProvider,
  passwordUsersAffected,
} from "@/server/domains/identity/actions/password-policy";
import { countTokensPastPolicy } from "@/server/domains/identity/actions/token-policy";
import { twoFactorCoverage } from "@/server/domains/identity/actions/two-factor";
import type { TwoFactorCoverage } from "@/server/domains/identity/models/two-factor-coverage";
import { getAppAuth } from "@/server/domains/identity/repositories/auth-instance";
import { adminAccountRules } from "@/server/domains/settings/actions/account-rules";
import { adminBreachCheckSettings } from "@/server/domains/settings/actions/breach-check";
import { adminPasswordResetSettings } from "@/server/domains/settings/actions/password-reset";
import { instanceSettings } from "@/server/domains/settings/actions/settings";
import { adminSignUpSettings } from "@/server/domains/settings/actions/sign-up";
import type { AccountRules } from "@/server/domains/settings/models/account-rules";
import type { BreachCheckPolicy } from "@/server/domains/settings/models/breach-check-policy";
import type {
  PasswordResetPolicy,
  PasswordResetReadiness,
} from "@/server/domains/settings/models/password-reset-policy";
import type { PasswordSignInPolicy } from "@/server/domains/settings/models/password-sign-in-policy";
import type { SignUpPolicy } from "@/server/domains/settings/models/sign-up-policy";
import type { TokenPolicy } from "@/server/domains/settings/models/token-policy";
import type { TwoFactorPolicy } from "@/server/domains/settings/models/two-factor-policy";
import type { SignUpReadiness } from "@/server/domains/settings/services/sign-up";
import { requestHeaders } from "@/server/http/request-headers";
import { AccountRulesPanel } from "./account-rules/AccountRulesPanel";
import { waysIn } from "./account-rules/overview";
import { BreachCheckForm } from "./BreachCheckForm";
import { PasswordPolicyForm } from "./PasswordPolicyForm";
import { PasswordResetForm } from "./PasswordResetForm";
import { IdentityProvidersPanel } from "./providers/IdentityProvidersPanel";
import { SectionFromAnchor } from "./SectionFromAnchor";
import { type SignInMethod, SignInMethodsPanel } from "./SignInMethodsPanel";
import { SignUpForm } from "./SignUpForm";
import { AUTH_SECTIONS, type AuthSection, authHref, authSection } from "./sections";
import { TokenPolicyForm } from "./TokenPolicyForm";
import { TwoFactorPolicyForm } from "./TwoFactorPolicyForm";

type MethodsT = Awaited<ReturnType<typeof getTranslations<"admin.settings.methods">>>;

/** What the tab's panels read, once per render. */
type AuthenticationData = {
  twoFactorPolicy: TwoFactorPolicy;
  coverage: TwoFactorCoverage;
  providers: ProviderRow[];
  passwordPolicy: PasswordSignInPolicy;
  usableProvider: boolean;
  affected: number;
  tokenPolicy: TokenPolicy;
  /** Active tokens that last longer than their owner's cap allows (162). */
  tokensPast: number;
  /** Self-registration (190) and what it needs first. */
  signUp: { policy: SignUpPolicy; readiness: SignUpReadiness };
  /** Forgot password by email (194) and what it needs first. */
  passwordReset: { policy: PasswordResetPolicy; readiness: PasswordResetReadiness };
  /** Have I Been Pwned's range check for new passwords (196), and when it last failed. */
  breachCheck: BreachCheckPolicy;
  /** Who may create accounts (191): the block list, and whether email is set up. */
  accountRules: AccountRules;
  mailReady: boolean;
};

/**
 * What the Sign-in methods panel lists (122, 106): email and password (with the *Root only* note
 * while a provider is on), each identity provider on or off, and two-factor's requirement.
 */
export const signInMethods = (
  {
    twoFactorPolicy,
    passwordPolicy,
    providers,
  }: Pick<AuthenticationData, "twoFactorPolicy" | "passwordPolicy" | "providers">,
  t: MethodsT,
): SignInMethod[] => [
  {
    name: t("password.name"),
    on: true,
    note:
      passwordPolicy === "root_only" && providers.some((p) => p.enabled)
        ? t("password.rootOnly")
        : t("password.note"),
  },
  ...providers.map((p) => ({
    name: `${p.name} (${p.typeLabel})`,
    on: p.enabled,
    note:
      p.status === "failing"
        ? t("provider.failing")
        : p.domains.length > 0
          ? t("provider.domains", { domains: p.domains.join(", ") })
          : t("provider.linkOnly"),
  })),
  {
    name: t("twoFactor.name"),
    on: twoFactorPolicy !== "optional",
    note: t(`twoFactor.${twoFactorPolicy}`),
  },
];

/**
 * The Authentication tab's panels, in order (122). Each is a server component with its own
 * heading; two-factor (105), identity providers (106) and SCIM (108) add one here, not a page.
 */
const PANELS: readonly {
  id: string;
  render: (data: AuthenticationData, t: MethodsT) => ReactNode;
}[] = [
  {
    id: "sign-in-methods",
    render: ({ twoFactorPolicy, passwordPolicy, providers }, t) => (
      <SignInMethodsPanel
        methods={signInMethods({ twoFactorPolicy, passwordPolicy, providers }, t)}
      />
    ),
  },
  {
    id: "who-may-create-accounts",
    render: ({ accountRules, signUp, providers, mailReady }) => (
      <AccountRulesPanel
        rules={accountRules}
        ways={waysIn({
          signUp: signUp.policy,
          providers,
          blockedDomains: accountRules.blockedDomains,
          mailReady,
        })}
      />
    ),
  },
  {
    id: "identity-providers",
    render: ({ providers }) => <IdentityProvidersPanel rows={providers} />,
  },
  {
    id: "password-sign-in",
    render: ({ passwordPolicy, usableProvider, affected }) => (
      <PasswordPolicyForm
        policy={passwordPolicy}
        usableProvider={usableProvider}
        affected={affected}
      />
    ),
  },
  {
    id: "self-registration",
    render: ({ signUp }) => <SignUpForm policy={signUp.policy} readiness={signUp.readiness} />,
  },
  {
    id: "forgot-password",
    render: ({ passwordReset }) => (
      <PasswordResetForm policy={passwordReset.policy} readiness={passwordReset.readiness} />
    ),
  },
  {
    id: "breached-passwords",
    render: ({ breachCheck }) => (
      <BreachCheckForm
        policy={{
          enabled: breachCheck.enabled,
          lastFailedAt: breachCheck.lastFailedAt?.toISOString() ?? null,
        }}
      />
    ),
  },
  {
    id: "two-factor",
    render: ({ twoFactorPolicy, coverage }) => (
      <TwoFactorPolicyForm policy={twoFactorPolicy} coverage={coverage} />
    ),
  },
  {
    id: "access-tokens",
    render: ({ tokenPolicy, tokensPast }) => (
      <TokenPolicyForm policy={tokenPolicy} past={tokensPast} />
    ),
  },
];

/**
 * Authentication's sub-tabs (192): pills, the current one marked. Also above a provider's page
 * (Add provider, Edit provider), with Providers current, so the way back stays in view.
 */
export const authSectionTabs = async (current: AuthSection) => {
  const t = await getTranslations("admin.settings.authSections");
  return (
    <TabLinks
      label={t("label")}
      tabs={AUTH_SECTIONS.map((s) => ({ id: s.id, label: t(s.id), href: authHref(s.id) }))}
      current={current}
      variant="pills"
      className="mb-0"
    />
  );
};

/**
 * Admin › Settings › Authentication: how people sign in, decided by root. The page calls it for
 * its panels (root only: the page already refused anyone else).
 */
export const AuthenticationTab = async ({ section: asked }: { section?: string } = {}) => {
  const request = await requestHeaders();
  const t = await getTranslations("admin.settings.methods");
  const app = getAppAuth();
  const [
    settings,
    coverage,
    providers,
    usableProvider,
    affected,
    tokensPast,
    signUp,
    accountRules,
    mailReady,
    passwordReset,
    breachCheck,
  ] = await Promise.all([
    instanceSettings(request),
    twoFactorCoverage(request),
    providerRows(request),
    hasUsableProvider(app),
    passwordUsersAffected(app),
    countTokensPastPolicy(request),
    adminSignUpSettings(request),
    adminAccountRules(request),
    providerMailReady(app),
    adminPasswordResetSettings(request),
    adminBreachCheckSettings(request),
  ]);
  const data = {
    twoFactorPolicy: settings.twoFactorPolicy,
    coverage,
    providers,
    passwordPolicy: settings.passwordSignInPolicy,
    usableProvider,
    affected,
    tokenPolicy: settings.tokenPolicy,
    tokensPast,
    signUp,
    accountRules,
    mailReady,
    passwordReset,
    breachCheck,
  };
  const section = authSection(asked);
  const shown = AUTH_SECTIONS.find((s) => s.id === section)?.panels ?? [];
  return (
    <>
      {await authSectionTabs(section)}
      {section === "overview" ? <SectionFromAnchor /> : null}
      {PANELS.filter((panel) => (shown as readonly string[]).includes(panel.id)).map((panel) => (
        // The id is the panel's anchor: the overview links to #self-registration (191).
        <Panel key={panel.id} id={panel.id} padding="lg">
          {panel.render(data, t)}
        </Panel>
      ))}
    </>
  );
};
