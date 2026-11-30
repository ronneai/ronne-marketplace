import { useTranslations } from "next-intl";
import { buttonClasses } from "@/components/ui/Button";
import { ssoFromForm } from "./actions";
import { BrandButton, isBrandPreset } from "./BrandButton";
import { ProviderIcon } from "./ProviderIcon";

/**
 * "Continue with <provider>" for each identity provider that's on (106): each a small form that
 * posts to the start action, so it works without JavaScript. 44px tall on a touch screen. The social
 * providers (192) follow, together, each as its brand's own button (`BrandButton`).
 */
export const ProviderButtons = ({
  providers,
  next,
  mode = "sign_in",
}: {
  providers: readonly { id: string; name: string; preset?: string }[];
  next: string;
  /** The sign-up page's wording for the social buttons, *Sign up with …* (192). */
  mode?: "sign_in" | "sign_up";
}) => {
  const t = useTranslations("auth.signIn");
  const tBrand = useTranslations("auth.brand");
  const social = providers.flatMap((p) =>
    isBrandPreset(p.preset) ? [{ id: p.id, name: p.name, preset: p.preset }] : [],
  );
  const company = providers.filter((p) => !isBrandPreset(p.preset));
  return (
    <div className="grid gap-2">
      {/* Both kinds on (192): the organization's own, then the social ones, each under its heading. */}
      {company.length > 0 && social.length > 0 ? (
        <p className="text-xs font-semibold text-muted">{tBrand("withOrganization")}</p>
      ) : null}
      {company.map((provider) => (
        <form key={provider.id} action={ssoFromForm}>
          <input type="hidden" name="provider" value={provider.id} />
          <input type="hidden" name="next" value={next} />
          <button type="submit" className={`${buttonClasses("secondary")} w-full`}>
            <ProviderIcon preset={provider.preset ?? "other"} />
            {t("continueWith", { provider: provider.name })}
          </button>
        </form>
      ))}
      {company.length > 0 && social.length > 0 ? (
        <p className="mt-2 text-xs font-semibold text-muted">{tBrand("orContinueWith")}</p>
      ) : null}
      {social.map((provider) => (
        <BrandButton key={provider.id} provider={provider} next={next} mode={mode} />
      ))}
    </div>
  );
};
