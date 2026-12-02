import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { inputClasses, Label } from "@/components/ui/Field";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { Table, Td, Th } from "@/components/ui/Table";
import { TypeBadge } from "@/components/ui/TypeBadge";
import {
  type ShownImport,
  SOURCE_STATES,
  type SourceRow,
  type SourceView,
} from "@/server/domains/imports/services/sources";

/** A link to what the import became: the item it was released as, else its draft or submission. */
const ImportLink = ({ entry }: { entry: ShownImport }) => {
  const t = useTranslations("author.sources");
  const draft = `@${entry.scope}/${entry.name}`;
  const item = entry.item;
  return (
    <span className="block text-xs">
      <Link href={`/submissions/${entry.submissionId}`} className="text-link underline">
        {t("importedAs", { name: draft })}
      </Link>
      {item ? (
        <>
          {" "}
          <Link
            href={
              item.workspace === "global"
                ? `/items/${encodeURIComponent(item.scope)}/${encodeURIComponent(item.name)}`
                : `/workspaces/${encodeURIComponent(item.workspace)}/items/${encodeURIComponent(item.scope)}/${encodeURIComponent(item.name)}`
            }
            className="text-link underline"
          >
            {t("released", { name: `@${item.scope}/${item.name}` })}
          </Link>
        </>
      ) : null}
    </span>
  );
};

/** An item's licence as 154's step 2 says it, against root's list as it is now. */
const Licence = ({ row }: { row: SourceRow }) => {
  const t = useTranslations("author.import.licence");
  const s = useTranslations("author.sources");
  const verdict = row.verdict;
  if (verdict.importable) return <span>{t("ok", { license: verdict.license })}</span>;
  return (
    <span className="grid gap-0.5">
      <span className="text-warning-text">
        {verdict.reason === "not-listed"
          ? t("notListed", { license: verdict.license })
          : t(verdict.reason)}
      </span>
      {row.noteWouldAdmit ? (
        <span className="text-xs text-muted">{s("noteWouldAdmit")}</span>
      ) : null}
    </span>
  );
};

/**
 * Teal where there's something to import (an item, or an update to one: *Update available* is
 * teal too), the soft fill for what's already here, amber for what can't come in.
 */
const STATE_TONES: Record<SourceRow["state"], BadgeTone> = {
  can: "accent",
  imported: "muted",
  cant: "warning",
};

const State = ({ row }: { row: SourceRow }) => {
  const t = useTranslations("author.sources");
  return (
    <span className="grid gap-1">
      <span className="flex flex-wrap gap-1">
        <Badge tone={STATE_TONES[row.state]}>{t(`states.${row.state}`)}</Badge>
        {row.changed ? <Badge tone="accent">{t("states.changed")}</Badge> : null}
      </span>
      {row.imports.map((entry) => (
        <ImportLink key={entry.submissionId} entry={entry} />
      ))}
    </span>
  );
};

/** Under Refresh, in the page's header: when the source was last read, and at which commit. */
export const ReadLine = ({ source }: { source: SourceView["source"] }) => {
  const t = useTranslations("author.sources");
  return (
    <p className="text-xs text-muted">
      {source.readAt && source.commit
        ? t.rich("readAt", {
            time: () => <LocalTime value={source.readAt ?? new Date(0)} />,
            commit: source.commit.slice(0, 7),
          })
        : t("notRead")}
    </p>
  );
};

/**
 * Beside the source's name: the repository on its host, in a new tab, as a bare icon like the
 * sidebar's Documentation. Its address never carries a token (`webUrl`), and the new tab gets no
 * opener or referrer.
 */
export const OpenRepository = ({ source }: { source: SourceView["source"] }) => (
  <NewTab
    href={source.webUrl}
    label={useTranslations("author.sources")("open", { name: source.name })}
    size={18}
  />
);

/** A bare icon that opens `href` in a new tab, with no opener or referrer; `label` names it. */
const NewTab = ({ href, label, size }: { href: string; label: string; size: number }) => {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className="touch-hit inline-flex shrink-0 rounded-sm text-muted outline-offset-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-focus"
    >
      <ExternalLink size={size} aria-hidden="true" />
    </a>
  );
};

/** The page's address with these filters and page, for the paging links. */
const hrefFor = (id: string, filters: SourceView["filters"], page: number) => {
  const params = new URLSearchParams();
  if (filters.type) params.set("type", filters.type);
  if (filters.state) params.set("state", filters.state);
  if (filters.q) params.set("q", filters.q);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return `/sources/${id}${query ? `?${query}` : ""}`;
};

/**
 * A source (201): why its last read failed (when it was read, and Refresh, are in the page's
 * header), the
 * filters and search, its items paged at 50 with their licence and state, and what was imported
 * from paths it no longer has. Ticked items go to `/import` as a plain form (`?source=…&item=…`),
 * which checks each again.
 */
export const SourceItems = ({ view }: { view: SourceView }) => {
  const t = useTranslations("author.sources");
  const { source, filters, facets } = view;
  const read = source.counts !== null;
  const filtered = filters.type !== null || filters.state !== null || filters.q !== "";
  return (
    <div className="grid gap-6">
      {source.lastError && source.lastErrorAt ? (
        <Notice
          kind="warn"
          title={t.rich("couldntRead", {
            time: () => <LocalTime value={source.lastErrorAt ?? new Date(0)} />,
            reason: t(`errors.${source.lastError}`),
          })}
        />
      ) : null}

      {read ? (
        <form
          method="get"
          action={`/sources/${source.id}`}
          aria-label={t("filters.label")}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="grid gap-1">
            <Label htmlFor="source-type">{t("filters.type")}</Label>
            <select
              id="source-type"
              name="type"
              defaultValue={filters.type ?? ""}
              className={inputClasses}
            >
              <option value="">{t("filters.allTypes")}</option>
              {Object.entries(facets.types)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([type, count]) => (
                  <option key={type} value={type}>
                    {t("filters.option", { label: type, count })}
                  </option>
                ))}
            </select>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="source-state">{t("filters.state")}</Label>
            <select
              id="source-state"
              name="state"
              defaultValue={filters.state ?? ""}
              className={inputClasses}
            >
              <option value="">{t("filters.allStates")}</option>
              {SOURCE_STATES.map((state) => (
                <option key={state} value={state}>
                  {t("filters.option", {
                    label: t(`states.${state}`),
                    count: facets.states[state],
                  })}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="source-q">{t("filters.search")}</Label>
            <input
              id="source-q"
              name="q"
              type="search"
              defaultValue={filters.q}
              spellCheck={false}
              className={inputClasses}
            />
          </div>
          <div>
            <Button type="submit" variant="secondary">
              {t("filters.apply")}
            </Button>
          </div>
        </form>
      ) : null}

      {read && view.rows.length === 0 ? (
        <Notice kind="info" title={filtered ? t("noMatch") : t("none")} />
      ) : null}

      {view.rows.length > 0 ? (
        <form method="get" action="/import" className="grid gap-3">
          <input type="hidden" name="source" value={source.id} />
          <Table aria-label={t("table.label", { name: source.name })}>
            <thead>
              <tr>
                <Th className="w-10">
                  <span className="sr-only">{t("table.choose")}</span>
                </Th>
                <Th>{t("table.type")}</Th>
                <Th>{t("table.name")}</Th>
                <Th>{t("table.path")}</Th>
                <Th>{t("table.licence")}</Th>
                <Th>{t("table.state")}</Th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((row) => (
                <tr key={row.key} className="align-top">
                  <Td className="py-2">
                    <input
                      type="checkbox"
                      name="item"
                      value={row.key}
                      disabled={!row.selectable}
                      aria-label={t("choose", { path: row.path })}
                      className="size-4 accent-(--accent)"
                    />
                  </Td>
                  <Td className="py-2">
                    <TypeBadge type={row.type} />
                  </Td>
                  <Td mono className="py-2">
                    {row.name}
                  </Td>
                  <Td mono className="py-2 break-all">
                    {row.path}
                    {row.webUrl ? (
                      // After the path's last word, so a long path wraps with the icon beside it.
                      <span className="ml-1.5 inline-block align-middle">
                        <NewTab
                          href={row.webUrl}
                          label={t("openItem", { path: row.path })}
                          size={14}
                        />
                      </span>
                    ) : null}
                  </Td>
                  <Td className="py-2">
                    <Licence row={row} />
                  </Td>
                  <Td className="py-2">
                    <State row={row} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit">{t("import")}</Button>
            <span className="text-xs text-muted">{t("importHint")}</span>
          </div>
        </form>
      ) : null}

      {view.pages > 1 ? (
        <nav aria-label={t("pages")} className="flex flex-wrap items-center gap-3 text-sm">
          {view.page > 1 ? (
            <Link href={hrefFor(source.id, filters, view.page - 1)} className="text-link underline">
              {t("previous")}
            </Link>
          ) : null}
          <span className="text-muted">{t("page", { page: view.page, pages: view.pages })}</span>
          {view.page < view.pages ? (
            <Link href={hrefFor(source.id, filters, view.page + 1)} className="text-link underline">
              {t("next")}
            </Link>
          ) : null}
        </nav>
      ) : null}

      {view.gone.length > 0 && view.page === view.pages ? (
        <section aria-labelledby="source-gone" className="grid gap-2">
          <h2 id="source-gone" className="text-base font-semibold text-fg">
            {t("gone.title")}
          </h2>
          <p className="text-sm text-muted">{t("gone.intro")}</p>
          <ul className="grid gap-2">
            {view.gone.map((entry) => (
              <li key={entry.submissionId} className="grid gap-0.5 text-sm">
                <code className="font-mono text-xs">{entry.sourcePath}</code>
                <ImportLink entry={entry} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
};
