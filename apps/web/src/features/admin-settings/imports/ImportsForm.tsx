"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { Help } from "@/components/help/Help";
import { Button } from "@/components/ui/Button";
import { inputClasses, Label } from "@/components/ui/Field";
import { useKeptActionState } from "@/components/ui/kept-form";
import { Notice } from "@/components/ui/Notice";
import { useToastWhen } from "@/components/ui/toast";
import type { ImportPolicy, ImportWho } from "@/server/domains/settings/models/import-policy";
import { saveImports } from "./actions";
import type { ImportsFormState } from "./types";

/** A licence root can tick, as the tab passes it (the catalogue stays on the server). */
export type LicenceChoice = { id: string; name: string; kind: LicenceKind };

export type LicenceKind =
  | "permissive"
  | "public-domain"
  | "attribution"
  | "weak-copyleft"
  | "copyleft"
  | "non-commercial"
  | "no-derivatives";

/** The kinds shown open: the ones whose licences let a company reuse an item as it is. */
const OPEN_KINDS: readonly LicenceKind[] = ["permissive", "public-domain", "attribution"];

/** The kinds folded away: each adds a condition most instances won't accept. */
const CONDITION_KINDS: readonly LicenceKind[] = [
  "weak-copyleft",
  "copyleft",
  "non-commercial",
  "no-derivatives",
];

/** A section of the form: a heading over its fields, a hairline above it. */
const Section = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <section aria-labelledby={id} className="grid gap-3 border-t border-hairline pt-5">
    <h3 id={id} className="text-sm font-semibold text-fg">
      {title}
    </h3>
    {children}
  </section>
);

/**
 * One row per kind: its name and what it means on the left, its licences as small toggles on the
 * right. The SPDX id is what the toggle shows (a machine value); the full name is in its title and
 * read by screen readers.
 */
const KindRows = ({
  kinds,
  licences,
  ticked,
  onToggle,
}: {
  kinds: readonly LicenceKind[];
  licences: readonly LicenceChoice[];
  ticked: ReadonlySet<string>;
  onToggle: (id: string, on: boolean) => void;
}) => {
  const t = useTranslations("admin.settings.imports");
  return (
    <div className="grid divide-y divide-hairline">
      {kinds.map((kind) => {
        const ofKind = licences.filter((licence) => licence.kind === kind);
        if (ofKind.length === 0) return null;
        return (
          <div
            key={kind}
            className="grid gap-2 py-3 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,14rem)_1fr] md:gap-4"
          >
            <div className="grid content-start gap-0.5">
              <h4 className="text-sm font-semibold text-fg">{t(`kinds.${kind}.name`)}</h4>
              <p className="text-xs text-muted">{t(`kinds.${kind}.means`)}</p>
            </div>
            <div className="flex flex-wrap content-start gap-1.5">
              {ofKind.map((licence) => (
                <label
                  key={licence.id}
                  title={licence.name}
                  className="cursor-pointer rounded-control border border-hairline px-2 py-1 font-mono text-xs text-muted hover:border-strong hover:text-fg has-[:checked]:border-accent has-[:checked]:bg-tint has-[:checked]:text-fg has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus pointer-coarse:py-2"
                >
                  <input
                    type="checkbox"
                    name="licences"
                    value={licence.id}
                    checked={ticked.has(licence.id)}
                    onChange={(event) => onToggle(licence.id, event.target.checked)}
                    className="sr-only"
                  />
                  {licence.id}
                  <span className="sr-only"> ({licence.name})</span>
                </label>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};

const WHO: readonly ImportWho[] = ["creators", "moderators", "root"];

/**
 * Admin › Settings › Imports (154): whether people may import items from other marketplaces' git
 * repositories, who, from which hosts (root's list decides, decision 5), under which licences (each
 * kind says what it means), and whether root may record permission notes for unlicensed items.
 * The licences that add a condition (copyleft, non-commercial, no derivatives) are folded away,
 * open when one of them, or an id the list doesn't name, is already allowed.
 */
export const ImportsForm = ({
  policy,
  licences,
  initial = {},
}: {
  policy: ImportPolicy;
  licences: readonly LicenceChoice[];
  initial?: ImportsFormState;
}) => {
  const t = useTranslations("admin.settings.imports");
  const { state, action, pending, onSubmit } = useKeptActionState(saveImports, initial);
  const fresh = state !== initial;
  useToastWhen(state, fresh && state.done ? t(`done.${state.done}`) : null);
  const [enabled, setEnabled] = useState(policy.enabled);
  const invalid = (field: string) => state.field === field || undefined;
  const known = new Set(licences.map((licence) => licence.id));
  const others = policy.licences.filter((id) => !known.has(id));
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    () => new Set(policy.licences.filter((id) => known.has(id))),
  );
  const onToggle = (id: string, on: boolean) =>
    setTicked((before) => {
      const after = new Set(before);
      if (on) after.add(id);
      else after.delete(id);
      return after;
    });
  const withConditions = licences.filter((licence) => CONDITION_KINDS.includes(licence.kind));
  const tickedWithConditions = withConditions.filter((licence) => ticked.has(licence.id)).length;
  return (
    <form
      action={action}
      onSubmit={onSubmit}
      aria-label={t("title")}
      className="grid gap-6"
      noValidate
    >
      <div className="grid gap-1">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-fg">{t("title")}</h2>
          <Help id="settings-imports" />
        </div>
        <p className="text-sm text-muted">{t("intro")}</p>
      </div>

      <label htmlFor="imports-enabled" className="flex items-start gap-2 text-sm text-fg">
        <input
          id="imports-enabled"
          name="enabled"
          type="checkbox"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          className="mt-0.5 size-4 accent-(--accent)"
        />
        <span className="grid gap-0.5">
          <span className="font-semibold">{t("enabled")}</span>
          <span className="text-muted">{t("enabledHint")}</span>
        </span>
      </label>

      <Section id="imports-who-title" title={t("who.legend")}>
        <div
          role="radiogroup"
          aria-labelledby="imports-who-title"
          className="flex flex-wrap gap-x-5 gap-y-2"
        >
          {WHO.map((value) => (
            <label key={value} className="flex items-center gap-2 text-sm text-fg">
              <input
                type="radio"
                name="who"
                value={value}
                defaultChecked={policy.who === value}
                className="size-4 accent-(--accent)"
              />
              {t(`who.${value}`)}
            </label>
          ))}
        </div>
      </Section>

      <Section id="imports-hosts-title" title={t("hosts.label")}>
        <div className="grid gap-1">
          <textarea
            id="imports-hosts"
            name="hosts"
            rows={2}
            defaultValue={policy.hosts.join("\n")}
            aria-labelledby="imports-hosts-title"
            aria-invalid={invalid("hosts")}
            aria-describedby="imports-hosts-hint"
            spellCheck={false}
            className={`${inputClasses} max-w-md font-mono`}
          />
          <p id="imports-hosts-hint" className="text-xs text-muted">
            {t("hosts.hint")}
          </p>
        </div>
      </Section>

      <Section id="imports-licences-title" title={t("licences.legend")}>
        <fieldset
          aria-labelledby="imports-licences-title"
          aria-invalid={invalid("licences")}
          className="grid min-w-0 gap-4"
        >
          <p className="text-sm text-muted">
            {t("licences.intro")} {t("licences.allowed", { count: ticked.size + others.length })}
          </p>
          <KindRows kinds={OPEN_KINDS} licences={licences} ticked={ticked} onToggle={onToggle} />
          <details
            open={tickedWithConditions > 0 || others.length > 0 || undefined}
            className="group rounded-control border border-hairline"
          >
            <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-2 px-3 py-2 text-sm text-fg">
              <span className="font-semibold">{t("licences.conditions")}</span>
              <span className="text-xs text-muted">
                {t("licences.conditionsTicked", {
                  ticked: tickedWithConditions,
                  count: withConditions.length,
                })}
              </span>
            </summary>
            <div className="grid gap-4 border-t border-hairline p-3">
              <p className="text-xs text-muted">{t("licences.conditionsHint")}</p>
              <KindRows
                kinds={CONDITION_KINDS}
                licences={licences}
                ticked={ticked}
                onToggle={onToggle}
              />
              <div className="grid gap-1 border-t border-hairline pt-3">
                <Label htmlFor="imports-licences-other">{t("licences.otherLabel")}</Label>
                <input
                  id="imports-licences-other"
                  name="licencesOther"
                  defaultValue={others.join(" ")}
                  aria-describedby="imports-licences-other-hint"
                  spellCheck={false}
                  className={`${inputClasses} max-w-md font-mono`}
                />
                <p id="imports-licences-other-hint" className="text-xs text-muted">
                  {t("licences.otherHint")}
                </p>
              </div>
            </div>
          </details>
        </fieldset>
      </Section>

      <Section id="imports-notes-title" title={t("notes")}>
        <label htmlFor="imports-notes" className="flex items-start gap-2 text-sm text-fg">
          <input
            id="imports-notes"
            name="permissionNotes"
            type="checkbox"
            defaultChecked={policy.permissionNotes}
            className="mt-0.5 size-4 accent-(--accent)"
          />
          <span className="text-muted">{t("notesHint")}</span>
        </label>
      </Section>

      {state.error ? <Notice kind="error" title={state.error} /> : null}
      {!fresh && state.done ? <Notice kind="info" title={t(`done.${state.done}`)} /> : null}
      <div>
        <Button type="submit" loading={pending}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
};
