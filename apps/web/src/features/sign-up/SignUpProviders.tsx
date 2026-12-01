import { useTranslations } from "next-intl";
import { ProviderButtons } from "@/features/sign-in/ProviderButtons";

/**
 * The sign-up page's social buttons (192): the providers that may create accounts, under "Or
 * continue with", worded *Sign up with …*. Nothing when there are none.
 */
export const SignUpProviders = ({
  providers,
}: {
  providers: readonly { id: string; name: string; preset: string }[];
}) => {
  const t = useTranslations("auth.brand");
  if (providers.length === 0) return null;
  return (
    <div className="grid gap-2">
      <p className="text-center text-xs text-muted">{t("orContinueWith")}</p>
      <ProviderButtons providers={providers} next="/" mode="sign_up" />
    </div>
  );
};
