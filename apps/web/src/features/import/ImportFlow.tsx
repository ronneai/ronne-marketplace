"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Help } from "@/components/help/Help";
import { Button } from "@/components/ui/Button";
import { inputClasses, Label } from "@/components/ui/Field";
import { useKeptActionState } from "@/components/ui/kept-form";
import { Notice } from "@/components/ui/Notice";
import { TypeBadge } from "@/components/ui/TypeBadge";
import type { ImportCandidate } from "@/server/domains/imports/services/imports";
import type { HandoffLeft } from "@/server/domains/imports/services/sources";
import { DESCRIPTION_MAX_LENGTH } from "../draft-editor/manifest-fields";
import type { ScopeOption } from "../submissions/types";
import { importChosen, lookAtSource } from "./actions";
import type { ImportPayload, ImportState, LookState } from "./types";

/** Each reason something isn't imported, as its message. */
const SKIPPED = {
  link: "skipped.link",
  hooks: "skipped.hooks",
  programs: "skipped.programs",
  "remote-plugin": "skipped.remotePlugin",
  "command-plugin": "skipped.commandPlugin",
  "invalid-manifest": "skipped.invalidManifest",
  outside: "skipped.outside",
  "not-an-item": "skipped.notAnItem",
  "client-specific": "skipped.clientSpecific",
  missing: "skipped.missing",
  submodule: "skipped.submodule",
  lfs: "skipped.lfs",
} as const;

type Note = { from: string; how: string; text: string; url: string; confirmed: boolean };
const EMPTY_NOTE: Note = { from: "", how: "email", text: "", url: "", confirmed: false };

/** Why an item can't come in, as the licence verdict says. */
const refusal = (licence: ImportCandidate["licence"]) =>
  licence.importable ? null : licence.reason;

/**
 * Importing items from another marketplace's git repository (154): where from (a URL or
 * `owner/repo`, or one of root's read repositories), what's there with each item's licence and
 * what its match set aside (decision 8), into which scope and under which names, and the import.
 * Root may record a permission note for an item without a licence on the list (decision 3).
 */
export const ImportFlow = ({
  scopes,
  initialScope,
  repositories,
  root,
  permissionNotes,
  initialLook = {},
  initialTake = {},
  initialChosen = [],
  handoff,
}: {
  scopes: readonly ScopeOption[];
  initialScope?: string;
  repositories: readonly { id: string; name: string }[];
  root: boolean;
  permissionNotes: boolean;
  /** Where the steps start: what a look or an import answered (the tests' way in). */
  initialLook?: LookState;
  initialTake?: ImportState;
  /** The items ticked on a source's page (201), chosen from the start. */
  initialChosen?: readonly string[];
  /**
   * Import… from a source (201): its name, and what was asked for but isn't here, with why; with
   * `initialLook` the items handed over, without it nothing could be.
   */
  handoff?: { name: string; left: readonly HandoffLeft[] };
}) => {
  const t = useTranslations("author.import");
  const look = useKeptActionState(lookAtSource, initialLook);
  const take = useKeptActionState(importChosen, initialTake);
  const [from, setFrom] = useState<"url" | "repository">(
    initialLook.asked?.repository ? "repository" : "url",
  );
  // The handoff's notices are about what it handed over: gone once the person looks elsewhere.
  const [handedOver, setHandedOver] = useState(handoff !== undefined);
  const [chosen, setChosen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(initialChosen.map((key) => [key, true])),
  );
  const [names, setNames] = useState<Record<string, string>>({});
  const [descriptions, setDescriptions] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, Note>>({});
  const [scope, setScope] = useState(initialScope ?? scopes[0]?.name ?? "");
  const preview = look.state.preview;
  const asked = look.state.asked;
  const canNote = root && permissionNotes;

  const picked = (preview?.items ?? []).filter((item) => chosen[item.key]);
  const payload: ImportPayload | null =
    preview && asked
      ? {
          ...asked,
          commit: preview.commit,
          scope,
          items: picked.map((item) => ({
            key: item.key,
            name: names[item.key] ?? item.name,
            ...(item.needsDescription ? { description: descriptions[item.key] ?? "" } : {}),
            ...(item.licence.importable ? {} : { permission: notes[item.key] ?? EMPTY_NOTE }),
          })),
        }
      : null;

  return (
    <div className="grid gap-8">
      {handoff && handedOver ? (
        <div className="grid gap-3">
          {preview ? (
            <Notice kind="info" title={t("handoff.from", { name: handoff.name })} />
          ) : null}
          {handoff.left.length > 0 ? (
            <Notice kind="warn" title={t("handoff.left", { count: handoff.left.length })}>
              <ul className="grid gap-0.5">
                {handoff.left.map((entry, index) => (
                  // Two keys cut short can read the same: their place tells them apart.
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes order.
                  <li key={index} className="font-mono text-xs">
                    {t(`handoff.${entry.reason}`, { key: entry.key, name: handoff.name })}
                  </li>
                ))}
              </ul>
            </Notice>
          ) : null}
        </div>
      ) : null}
      <form
        action={look.action}
        onSubmit={(event) => {
          setHandedOver(false);
          look.onSubmit(event);
        }}
        aria-label={t("where.title")}
        className="grid gap-4"
        noValidate
      >
        <h2 className="text-base font-semibold text-fg">{t("where.title")}</h2>
        {repositories.length > 0 ? (
          <fieldset className="flex flex-wrap gap-4">
            <legend className="sr-only">{t("where.from")}</legend>
            {(["url", "repository"] as const).map((value) => (
              <label key={value} className="flex items-center gap-2 text-sm text-fg">
                <input
                  type="radio"
                  name="from"
                  value={value}
                  checked={from === value}
                  onChange={() => setFrom(value)}
                  className="size-4 accent-(--accent)"
                />
                {t(`where.${value}`)}
              </label>
            ))}
          </fieldset>
        ) : null}
        {from === "url" ? (
          <div className="grid gap-1">
            <Label htmlFor="import-source">{t("where.source")}</Label>
            <input
              id="import-source"
              name="source"
              defaultValue={asked?.source ?? ""}
              aria-describedby="import-source-hint"
              spellCheck={false}
              className={`${inputClasses} font-mono`}
            />
            <p id="import-source-hint" className="text-xs text-muted">
              {t("where.sourceHint")}
            </p>
          </div>
        ) : (
          <div className="grid gap-1">
            <Label htmlFor="import-repository">{t("where.repository")}</Label>
            <select
              id="import-repository"
              name="repository"
              defaultValue={asked?.repository || undefined}
              className={inputClasses}
            >
              {repositories.map((repository) => (
                <option key={repository.id} value={repository.id}>
                  {repository.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1">
            <Label htmlFor="import-ref">{t("where.ref")}</Label>
            <input
              id="import-ref"
              name="ref"
              defaultValue={asked?.ref ?? ""}
              placeholder={t("where.refPlaceholder")}
              spellCheck={false}
              className={`${inputClasses} font-mono`}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="import-path">{t("where.path")}</Label>
            <input
              id="import-path"
              name="path"
              defaultValue={asked?.path ?? ""}
              placeholder={t("where.pathPlaceholder")}
              spellCheck={false}
              className={`${inputClasses} font-mono`}
            />
          </div>
        </div>
        {look.state.error ? <Notice kind="error" title={look.state.error} /> : null}
        <div>
          <Button type="submit" loading={look.pending}>
            {t("where.look")}
          </Button>
        </div>
      </form>

      {preview ? (
        <form
          action={take.action}
          onSubmit={take.onSubmit}
          aria-label={t("found.title")}
          className="grid gap-4"
          noValidate
        >
          <div className="grid gap-1">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-fg">{t("found.title")}</h2>
              <Help id="import-licences" />
            </div>
            <p className="text-sm text-muted">
              {t("found.at", {
                ref: preview.ref.replace(/^refs\/(heads|tags)\//, ""),
                commit: preview.commit.slice(0, 7),
              })}
            </p>
          </div>
          {preview.items.length === 0 ? (
            <Notice kind="info" title={t("found.none")} />
          ) : (
            <ul className="grid gap-3">
              {preview.items.map((item) => {
                const why = refusal(item.licence);
                const blocked = why !== null && !canNote;
                const note = notes[item.key] ?? EMPTY_NOTE;
                const setNote = (change: Partial<Note>) =>
                  setNotes({ ...notes, [item.key]: { ...note, ...change } });
                const setAside = item.licence.importable
                  ? item.licence.setAside
                  : item.licence.reason === "not-listed"
                    ? item.licence.setAside
                    : [];
                return (
                  <li
                    key={item.key}
                    className="grid gap-2 rounded-panel border border-hairline p-3"
                  >
                    <label className="flex flex-wrap items-center gap-2 text-sm text-fg">
                      <input
                        type="checkbox"
                        checked={chosen[item.key] ?? false}
                        disabled={blocked}
                        onChange={(event) =>
                          setChosen({ ...chosen, [item.key]: event.target.checked })
                        }
                        aria-label={t("found.choose", { path: item.path })}
                        className="size-4 accent-(--accent)"
                      />
                      <TypeBadge type={item.type} />
                      <code className="font-mono text-xs">{item.path}</code>
                      <span className="text-xs text-muted">
                        {t("found.via", { where: item.foundBy })}
                      </span>
                    </label>
                    <p className="text-sm">
                      {item.licence.importable ? (
                        <span className="text-fg">
                          {t("licence.ok", { license: item.licence.license })}
                        </span>
                      ) : (
                        <span className="text-warning">
                          {item.licence.reason === "not-listed"
                            ? t("licence.notListed", { license: item.licence.license })
                            : t(`licence.${item.licence.reason}`)}
                        </span>
                      )}
                    </p>
                    {setAside.length > 0 ? (
                      <div className="grid gap-1 text-xs text-muted">
                        <span>{t("licence.setAside")}</span>
                        <ul className="grid gap-0.5 pl-3">
                          {setAside.flatMap((file) =>
                            file.lines.map((line) => (
                              <li key={`${file.path}:${line}`} className="font-mono">
                                {line}
                              </li>
                            )),
                          )}
                        </ul>
                      </div>
                    ) : null}
                    {why !== null && !canNote ? (
                      <p className="text-xs text-muted">{t("licence.askRoot")}</p>
                    ) : null}
                    {chosen[item.key] ? (
                      <div className="grid gap-1 sm:max-w-sm">
                        <Label htmlFor={`import-name-${item.key}`}>{t("found.name")}</Label>
                        <input
                          id={`import-name-${item.key}`}
                          value={names[item.key] ?? item.name}
                          onChange={(event) =>
                            setNames({ ...names, [item.key]: event.target.value })
                          }
                          spellCheck={false}
                          className={`${inputClasses} font-mono`}
                        />
                      </div>
                    ) : null}
                    {chosen[item.key] && item.needsDescription ? (
                      <div className="grid gap-1">
                        <Label htmlFor={`import-description-${item.key}`}>
                          {t("found.description")}
                        </Label>
                        <p className="text-xs text-muted">{t("found.describe")}</p>
                        <textarea
                          id={`import-description-${item.key}`}
                          value={descriptions[item.key] ?? ""}
                          onChange={(event) =>
                            setDescriptions({ ...descriptions, [item.key]: event.target.value })
                          }
                          rows={2}
                          maxLength={DESCRIPTION_MAX_LENGTH}
                          required
                          className={inputClasses}
                        />
                      </div>
                    ) : null}
                    {chosen[item.key] && why !== null && canNote ? (
                      <fieldset className="grid gap-2 rounded-control border border-hairline p-3">
                        <legend className="text-sm font-semibold text-fg">{t("note.title")}</legend>
                        <p className="text-xs text-muted">{t("note.intro")}</p>
                        <Label htmlFor={`note-from-${item.key}`}>{t("note.from")}</Label>
                        <input
                          id={`note-from-${item.key}`}
                          value={note.from}
                          onChange={(event) => setNote({ from: event.target.value })}
                          className={inputClasses}
                        />
                        <Label htmlFor={`note-how-${item.key}`}>{t("note.how")}</Label>
                        <select
                          id={`note-how-${item.key}`}
                          value={note.how}
                          onChange={(event) => setNote({ how: event.target.value })}
                          className={inputClasses}
                        >
                          {(["email", "agreement", "statement"] as const).map((how) => (
                            <option key={how} value={how}>
                              {t(`note.ways.${how}`)}
                            </option>
                          ))}
                        </select>
                        <Label htmlFor={`note-text-${item.key}`}>{t("note.text")}</Label>
                        <textarea
                          id={`note-text-${item.key}`}
                          rows={3}
                          value={note.text}
                          onChange={(event) => setNote({ text: event.target.value })}
                          className={inputClasses}
                        />
                        <Label htmlFor={`note-url-${item.key}`}>{t("note.url")}</Label>
                        <input
                          id={`note-url-${item.key}`}
                          type="url"
                          value={note.url}
                          onChange={(event) => setNote({ url: event.target.value })}
                          className={inputClasses}
                        />
                        <Label htmlFor={`note-proof-${item.key}`}>{t("note.proof")}</Label>
                        <input
                          id={`note-proof-${item.key}`}
                          name={`proof:${item.key}`}
                          type="file"
                          accept="application/pdf,image/png,image/jpeg,image/gif,image/webp,text/plain"
                          className="text-sm"
                        />
                        <label className="flex items-start gap-2 text-sm text-fg">
                          <input
                            type="checkbox"
                            checked={note.confirmed}
                            onChange={(event) => setNote({ confirmed: event.target.checked })}
                            className="mt-0.5 size-4 accent-(--accent)"
                          />
                          {t("note.confirm")}
                        </label>
                      </fieldset>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {preview.leftOut.length > 0 || preview.skipped.length > 0 ? (
            <details className="text-sm text-muted">
              <summary>
                {t("found.notImported", { count: preview.leftOut.length + preview.skipped.length })}
              </summary>
              <ul className="mt-2 grid gap-0.5 pl-4">
                {[...preview.leftOut, ...preview.skipped].map((entry) => (
                  <li key={`${entry.path}:${entry.reason}`}>
                    <code className="font-mono text-xs">{entry.path}</code>{" "}
                    {t(SKIPPED[entry.reason as keyof typeof SKIPPED] ?? "skipped.notAnItem")}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {picked.length > 0 ? (
            <div className="grid gap-1 sm:max-w-sm">
              <Label htmlFor="import-scope">{t("into.scope")}</Label>
              <select
                id="import-scope"
                value={scope}
                onChange={(event) => setScope(event.target.value)}
                className={inputClasses}
              >
                {scopes.map((option) => (
                  <option key={option.name} value={option.name}>
                    @{option.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <input type="hidden" name="payload" value={payload ? JSON.stringify(payload) : ""} />
          {take.state.error ? <Notice kind="error" title={take.state.error} /> : null}
          {take.state.imported ? (
            <Notice kind="info" title={t("done.title", { count: take.state.imported.length })}>
              <ul className="grid gap-1">
                {take.state.imported.map((entry) => (
                  <li key={entry.draftId}>
                    <Link href={`/submissions/${entry.draftId}`} className="text-link underline">
                      {entry.name}
                    </Link>{" "}
                    {entry.updated ? t("done.updated") : t("done.created")}
                  </li>
                ))}
              </ul>
            </Notice>
          ) : null}
          <div>
            <Button type="submit" loading={take.pending} disabled={picked.length === 0}>
              {t("into.import", { count: picked.length })}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
};
