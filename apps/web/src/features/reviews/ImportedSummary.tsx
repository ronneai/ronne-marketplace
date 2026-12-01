import { useTranslations } from "next-intl";
import { Help } from "@/components/help/Help";
import type { ImportFlag } from "@/server/domains/imports/models/import-permission";
import type { ImportView } from "@/server/domains/submissions/services/review-page";
import { WithdrawPermission } from "./WithdrawPermission";

/** `github.com/acme/skills`: the source's host and path, never a token (there's none stored). */
const sourceOf = (url: string): string => {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname.replace(/\.git$/, "")}`;
  } catch {
    return url;
  }
};

/**
 * Where an imported draft came from (154), above its files on the review page: the *Imported* flag
 * (and the permission note's, when root recorded one), the source, path, commit and licence, the
 * lines the licence match set aside for a person to read (decision 8), and the note itself.
 */
export const ImportedSummary = ({
  submissionId,
  flags,
  imported,
}: {
  submissionId: string;
  flags: readonly ImportFlag[];
  imported: ImportView | null;
}) => {
  const t = useTranslations("author.review.imported");
  if (!imported) return null;
  return (
    <section
      aria-labelledby="imported-heading"
      className="grid gap-2 rounded-panel border border-hairline bg-surface p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="imported-heading" className="text-sm font-semibold text-fg">
          {t("heading")}
        </h2>
        <Help id="import-provenance" />
        {flags.map((flag) => (
          <span
            key={flag}
            className={`rounded-control px-2 py-0.5 text-xs font-semibold ${
              flag === "imported" ? "bg-tint text-fg" : "bg-warning-subtle text-fg"
            }`}
          >
            {t(`flags.${flag}`)}
          </span>
        ))}
        {imported.notScanned ? (
          <span className="rounded-control bg-warning-subtle px-2 py-0.5 text-xs font-semibold text-fg">
            {t("notScanned", { why: imported.notScanned })}
          </span>
        ) : null}
      </div>
      <p className="text-sm text-fg">
        {t("line", {
          source: sourceOf(imported.sourceUrl),
          path: imported.sourcePath,
          commit: imported.commit.slice(0, 7),
          license: imported.license ?? "NOASSERTION",
        })}
      </p>
      {imported.setAside.length > 0 ? (
        <div className="grid gap-1 text-xs text-muted">
          <span>{t("setAside")}</span>
          <ul className="grid gap-0.5 pl-3 font-mono">
            {imported.setAside.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {imported.permission ? (
        <div className="grid gap-1 text-sm">
          <p className="text-fg">
            {t("note.by", {
              from: imported.permission.from,
              how: imported.permission.how,
            })}
          </p>
          <blockquote className="border-l-2 border-hairline pl-3 whitespace-pre-wrap text-muted">
            {imported.permission.text}
          </blockquote>
          {imported.permission.url ? (
            <a
              href={imported.permission.url}
              rel="noopener noreferrer nofollow"
              target="_blank"
              className="text-link underline"
            >
              {t("note.link")}
            </a>
          ) : null}
          {imported.hasProof && imported.canReadProof ? (
            <a
              href={`/submissions/${submissionId}/import-proof`}
              className="text-link underline"
              download
            >
              {t("note.proof")}
            </a>
          ) : null}
          {imported.canWithdraw ? <WithdrawPermission id={submissionId} /> : null}
        </div>
      ) : null}
    </section>
  );
};
