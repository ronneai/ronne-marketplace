import { useTranslations } from "next-intl";
import { Help } from "@/components/help/Help";
import { buttonClasses } from "@/components/ui/Button";
import { inputClasses, Label } from "@/components/ui/Field";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { ssoFromForm } from "@/features/sign-in/actions";
import { ProviderIcon } from "@/features/sign-in/ProviderIcon";
import type { SignInMethods } from "@/server/domains/identity/services/sign-in-methods";
import { linkProviderFromForm, setPasswordFromForm, unlinkProviderFromForm } from "./actions";

/** What the last link or unlink did, from the page's address (it works without JavaScript). */
export type SignInMethodsOutcome = {
  linked: string | null;
  unlinked: string | null;
  error: string | null;
  provider: string | null;
  /** A first password was just set (192). */
  passwordSet?: boolean;
};

const ERRORS = [
  "wrong_password",
  "wrong_code",
  "used",
  "rate_limited",
  "not_fresh",
  "already_linked",
  "linked_to_another",
  "last_way",
  "not_linked",
  "provider_error",
  "expired",
  "unavailable",
  "managed",
  "company",
  "has_password",
  "too_short",
  "too_long",
  "common",
  "mismatch",
] as const;
type MethodsError = (typeof ERRORS)[number];
const isError = (value: string | null): value is MethodsError =>
  value !== null && (ERRORS as readonly string[]).includes(value);

/**
 * Account › Sign-in methods (192): the password (set or not) and each linked provider with when
 * it was linked; Link, after the password and two-factor code (or, with no password, within 10
 * minutes of signing in through a linked provider), for each provider on and not linked yet; and
 * Unlink while another way in remains. Every form posts to a server action, without JavaScript too.
 */
export const SignInMethodsSection = ({
  methods,
  outcome,
}: {
  methods: SignInMethods & { twoFactor: boolean };
  outcome: SignInMethodsOutcome;
}) => {
  const t = useTranslations("account.methods");
  // Only the instance's own providers are named: never text from the page's address.
  const nameOf = (id: string | null) =>
    id && Object.hasOwn(methods.names, id) ? (methods.names[id] ?? null) : null;
  const linkedName = nameOf(outcome.linked);
  const unlinkedName = nameOf(outcome.unlinked);
  const reLinkable = methods.linked.filter((p) => p.enabled);
  // Only a social-only account, not SCIM's, may set a first password (192); others may only link.
  const mayChoosePassword = methods.socialOnly && !methods.managed;
  return (
    <section aria-labelledby="methods-title" className="grid gap-5">
      <div className="grid gap-1">
        <div className="flex items-center gap-2">
          <h2 id="methods-title" className="text-base font-semibold text-fg">
            {t("title")}
          </h2>
          <Help id="sign-in-methods" />
        </div>
        <p className="text-sm text-muted">{t("intro")}</p>
      </div>

      {linkedName ? <Notice kind="info">{t("linked", { name: linkedName })}</Notice> : null}
      {unlinkedName ? <Notice kind="info">{t("unlinked", { name: unlinkedName })}</Notice> : null}
      {outcome.passwordSet ? <Notice kind="info">{t("passwordSetDone")}</Notice> : null}
      {isError(outcome.error) ? (
        <Notice kind="error">
          {nameOf(outcome.provider)
            ? t(`errors.${outcome.error}`, { name: nameOf(outcome.provider) ?? "" })
            : t(`errorsUnnamed.${outcome.error}`)}
        </Notice>
      ) : null}

      <ul className="grid divide-y divide-hairline rounded-panel border border-hairline">
        <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <span className="grid gap-0.5">
            <span className="text-sm font-semibold text-fg">{t("password")}</span>
            <span className="text-sm text-muted">
              {methods.password ? t("passwordSet") : t("passwordNotSet")}
              {methods.password && !methods.passwordSignsIn ? ` ${t("passwordRootOnly")}` : ""}
            </span>
          </span>
        </li>
        {methods.linked.map((p) => (
          <li
            key={p.providerId}
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          >
            <span className="grid gap-0.5">
              <span className="flex items-center gap-2 text-sm font-semibold text-fg">
                <ProviderIcon preset={p.preset} />
                {p.name}
              </span>
              <span className="text-sm text-muted">
                {t("linkedOn")} <LocalTime value={p.linkedAt} precision="day" />
                {p.enabled ? "" : ` ${t("providerOff")}`}
              </span>
            </span>
            <form action={unlinkProviderFromForm} className="grid justify-items-end gap-1">
              <input type="hidden" name="provider" value={p.providerId} />
              <button
                type="submit"
                className={buttonClasses("secondary")}
                disabled={!p.canUnlink}
                aria-describedby={p.canUnlink ? undefined : `unlink-${p.providerId}-why`}
              >
                {t("unlink", { name: p.name })}
              </button>
              {p.canUnlink ? null : (
                <span id={`unlink-${p.providerId}-why`} className="text-xs text-muted">
                  {t("lastWay")}
                </span>
              )}
            </form>
          </li>
        ))}
      </ul>

      {!methods.password && methods.managed ? (
        <Notice kind="info">{t("managedNote")}</Notice>
      ) : !methods.password && !methods.socialOnly ? (
        <Notice kind="info">{t("companyNote")}</Notice>
      ) : null}

      {/* Without a password, both setting one and linking need a sign-in in the last 10 minutes. */}
      {!methods.password && !methods.fresh && (mayChoosePassword || methods.linkable.length > 0) ? (
        <div className="grid gap-2">
          <p className="text-sm text-muted">
            {reLinkable.length === 0
              ? t("askRoot")
              : mayChoosePassword
                ? t("signInAgain")
                : t("signInAgainToLink")}
          </p>
          <div className="flex flex-wrap gap-2">
            {reLinkable.map((p) => (
              <form key={p.providerId} action={ssoFromForm}>
                <input type="hidden" name="provider" value={p.providerId} />
                <input type="hidden" name="next" value="/account/sign-in-methods" />
                <button type="submit" className={buttonClasses("secondary")}>
                  {t("signInAgainWith", { name: p.name })}
                </button>
              </form>
            ))}
          </div>
        </div>
      ) : null}

      {!methods.password && mayChoosePassword && methods.fresh ? (
        <form
          action={setPasswordFromForm}
          className="grid gap-3 rounded-panel border border-hairline px-4 py-3"
        >
          <h3 className="text-sm font-semibold text-fg">{t("setPasswordTitle")}</h3>
          <p className="text-sm text-muted">{t("setPasswordIntro")}</p>
          <div className="grid gap-1">
            <Label htmlFor="set-password">{t("newPassword")}</Label>
            <PasswordInput id="set-password" name="password" autoComplete="new-password" required />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="set-password-confirm">{t("confirmPassword")}</Label>
            <PasswordInput
              id="set-password-confirm"
              name="confirm"
              autoComplete="new-password"
              required
            />
          </div>
          <div>
            <button type="submit" className={buttonClasses("primary")}>
              {t("setPasswordButton")}
            </button>
          </div>
        </form>
      ) : null}

      {methods.linkable.length > 0 && (methods.password || methods.fresh) ? (
        <div className="grid gap-3">
          <h3 className="text-sm font-semibold text-fg">{t("linkTitle")}</h3>
          {methods.linkable.map((p) => (
            <form
              key={p.providerId}
              action={linkProviderFromForm}
              className="grid gap-3 rounded-panel border border-hairline px-4 py-3"
            >
              <input type="hidden" name="provider" value={p.providerId} />
              {methods.password ? (
                <div className="grid gap-1">
                  <Label htmlFor={`link-${p.providerId}-password`}>{t("yourPassword")}</Label>
                  <PasswordInput
                    id={`link-${p.providerId}-password`}
                    name="password"
                    autoComplete="current-password"
                    required
                  />
                </div>
              ) : null}
              {methods.password && methods.twoFactor ? (
                <div className="grid gap-1">
                  <Label htmlFor={`link-${p.providerId}-code`}>{t("code")}</Label>
                  <input
                    id={`link-${p.providerId}-code`}
                    name="code"
                    autoComplete="one-time-code"
                    required
                    className={inputClasses}
                  />
                </div>
              ) : null}
              <div>
                <button type="submit" className={buttonClasses("primary")}>
                  {t("link", { name: p.name })}
                </button>
              </div>
            </form>
          ))}
        </div>
      ) : null}
    </section>
  );
};
