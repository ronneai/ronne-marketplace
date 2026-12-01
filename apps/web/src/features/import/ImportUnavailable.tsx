import { useTranslations } from "next-intl";
import { Notice } from "@/components/ui/Notice";

/** Why the import page has nothing to do (154): imports are off, or this person may not import. */
export const ImportUnavailable = ({ why }: { why: "off" | "notAllowed" }) => {
  const t = useTranslations("author.import");
  return <Notice kind="info" title={t(why)} />;
};
