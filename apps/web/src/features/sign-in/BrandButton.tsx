import { useTranslations } from "next-intl";
import { ssoFromForm } from "./actions";
import { GoogleMark, LinkedInMark } from "./ProviderIcon";

/** The social presets that have a brand button of their own (192). */
export const BRAND_PRESETS = ["google-account", "linkedin"] as const;
export type BrandPreset = (typeof BRAND_PRESETS)[number];
export const isBrandPreset = (preset: string | undefined): preset is BrandPreset =>
  (BRAND_PRESETS as readonly string[]).includes(preset ?? "");

const SHAPE =
  "inline-flex h-10 pointer-coarse:h-11 w-full items-center justify-center rounded-[4px] outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus";

/**
 * A social provider's own button (192), as each brand's guidelines ask, built here rather than a
 * vendor's script (no visitor data goes to it before they click):
 * - Google: its light or dark theme with the page (fill, 1px inside stroke and text from Google's
 *   branding guidelines), the standard colour "G" unchanged on white, 12px before it, 10px after,
 *   12px after the text, Google Sans Medium 14/20, the text translated as Google encourages;
 * - LinkedIn: its blue with the white "in" mark, in English (owner, 2026-11-20), named in each
 *   language for screen readers.
 * The same size as each other, 40px tall (44px on a coarse pointer). A form posting to the start
 * action, so it works without JavaScript.
 */
export const BrandButton = ({
  provider,
  next,
  mode = "sign_in",
}: {
  provider: { id: string; name: string; preset: BrandPreset };
  next: string;
  mode?: "sign_in" | "sign_up";
}) => {
  const t = useTranslations("auth.brand");
  const google = provider.preset === "google-account";
  const label = t(`${google ? "google" : "linkedin"}.${mode === "sign_up" ? "signUp" : "signIn"}`);
  return (
    <form action={ssoFromForm}>
      <input type="hidden" name="provider" value={provider.id} />
      <input type="hidden" name="next" value={next} />
      {google ? (
        <button
          type="submit"
          data-brand="google"
          className={`${SHAPE} gap-2.5 border border-(--brand-google-stroke) bg-(--brand-google-fill) pr-3 pl-3 text-[14px] leading-5 font-medium text-(--brand-google-text) font-[family-name:var(--font-google-sans)]`}
        >
          <span className="inline-flex size-5 items-center justify-center rounded-full bg-white">
            <GoogleMark className="size-[18px]" />
          </span>
          <span>{label}</span>
        </button>
      ) : (
        <button
          type="submit"
          data-brand="linkedin"
          aria-label={t("linkedin.accessible", { mode })}
          className={`${SHAPE} gap-2.5 bg-(--brand-linkedin-fill) pr-3 pl-3 text-[14px] leading-5 font-semibold text-(--brand-linkedin-text)`}
        >
          <LinkedInMark className="size-5 fill-(--brand-linkedin-text)" />
          {/* English, as LinkedIn's own buttons are (192); the accessible name starts with these
              words (WCAG 2.5.3), then says them in the page's language. */}
          <span lang="en">{label}</span>
        </button>
      )}
    </form>
  );
};
