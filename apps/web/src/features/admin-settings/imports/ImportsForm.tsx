"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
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

const KINDS: readonly LicenceKind[] = [
  "permissive",
  "public-domain",
  "attribution",
  "weak-copyleft",
  "copyleft",
  "non-commercial",
  "no-derivatives",
];

const WHO: readonly ImportWho[] = ["creators", "moderators", "root"];

/**
 * Admin › Settings › Imports (154): whether people may import items from other marketplaces' git
 * repositories, who, from which hosts (root's list decides, decision 5), under which licences (each
 * kind says what it means), and whether root may record permission notes for unlicensed items.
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

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold text-fg">{t("who.legend")}</legend>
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
      </fieldset>

      <div className="grid gap-1">
        <Label htmlFor="imports-hosts">{t("hosts.label")}</Label>
        <textarea
          id="imports-hosts"
          name="hosts"
          rows={3}
          defaultValue={policy.hosts.join("\n")}
          aria-invalid={invalid("hosts")}
          aria-describedby="imports-hosts-hint"
          spellCheck={false}
          className={`${inputClasses} font-mono`}
        />
        <p id="imports-hosts-hint" className="text-xs text-muted">
          {t("hosts.hint")}
        </p>
      </div>

      <fieldset className="grid gap-3" aria-invalid={invalid("licences")}>
        <legend className="mb-1 text-sm font-semibold text-fg">{t("licences.legend")}</legend>
        <p className="text-sm text-muted">{t("licences.intro")}</p>
        <div className="grid gap-4 md:grid-cols-2">
          {KINDS.map((kind) => {
            const ofKind = licences.filter((licence) => licence.kind === kind);
            if (ofKind.length === 0) return null;
            return (
              <div key={kind} className="grid content-start gap-1.5">
                <h3 className="text-sm font-semibold text-fg">{t(`kinds.${kind}.name`)}</h3>
                <p className="text-xs text-muted">{t(`kinds.${kind}.means`)}</p>
                {ofKind.map((licence) => (
                  <label key={licence.id} className="flex items-center gap-2 text-sm text-fg">
                    <input
                      type="checkbox"
                      name="licences"
                      value={licence.id}
                      defaultChecked={policy.licences.includes(licence.id)}
                      className="size-4 accent-(--accent)"
                    />
                    <span>
                      {licence.name}{" "}
                      <code className="font-mono text-xs text-muted">{licence.id}</code>
                    </span>
                  </label>
                ))}
              </div>
            );
          })}
        </div>
        <div className="grid gap-1">
          <Label htmlFor="imports-licences-other">{t("licences.otherLabel")}</Label>
          <input
            id="imports-licences-other"
            name="licencesOther"
            defaultValue={others.join(" ")}
            aria-describedby="imports-licences-other-hint"
            spellCheck={false}
            className={`${inputClasses} font-mono`}
          />
          <p id="imports-licences-other-hint" className="text-xs text-muted">
            {t("licences.otherHint")}
          </p>
        </div>
      </fieldset>

      <label htmlFor="imports-notes" className="flex items-start gap-2 text-sm text-fg">
        <input
          id="imports-notes"
          name="permissionNotes"
          type="checkbox"
          defaultChecked={policy.permissionNotes}
          className="mt-0.5 size-4 accent-(--accent)"
        />
        <span className="grid gap-0.5">
          <span className="font-semibold">{t("notes")}</span>
          <span className="text-muted">{t("notesHint")}</span>
        </span>
      </label>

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
