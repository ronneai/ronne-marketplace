import { useTranslations } from "next-intl";
import type { VersionDetail } from "@/server/domains/items/models/item";

/** `github.com/acme/skills`: the source's host and path. */
const sourceOf = (url: string): string => {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname.replace(/\.git$/, "")}`;
  } catch {
    return url;
  }
};

/**
 * Where an imported version came from (154), on the item page's Overview: the *Imported* flag, its
 * permission note's when one applies, and the source, path, commit and licence.
 */
export const ImportedLine = ({ imported }: { imported: VersionDetail["imported"] }) => {
  const t = useTranslations("item.overview.imported");
  if (!imported) return null;
  return (
    <div className="grid gap-1">
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <span className="rounded-control bg-tint px-2 py-0.5 text-xs font-semibold text-fg">
          {t("flag")}
        </span>
        {imported.permission !== "none" ? (
          <span className="rounded-control bg-warning-subtle px-2 py-0.5 text-xs font-semibold text-fg">
            {t(imported.permission === "recorded" ? "permission" : "withdrawn")}
          </span>
        ) : null}
        <span>
          {t("line", {
            source: sourceOf(imported.sourceUrl),
            path: imported.sourcePath,
            commit: imported.commit.slice(0, 7),
            license: imported.license ?? "NOASSERTION",
          })}
        </span>
      </p>
      {imported.setAside.length > 0 ? (
        <div className="grid gap-0.5 text-xs text-muted">
          <span>{t("setAside")}</span>
          <ul className="grid gap-0.5 pl-3 font-mono">
            {imported.setAside.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {imported.note ? (
        <div className="grid gap-0.5 text-sm text-muted">
          <span>{t("note", { from: imported.note.from, how: imported.note.how })}</span>
          <blockquote className="border-l-2 border-hairline pl-3 whitespace-pre-wrap">
            {imported.note.text}
          </blockquote>
        </div>
      ) : null}
    </div>
  );
};
