"use client";

import { ITEM_TYPES, type ItemType } from "@ronneai/core";
import { useTranslations } from "next-intl";
import { type FormEvent, useActionState, useEffect, useState, useTransition } from "react";
import { Help } from "@/components/help/Help";
import { reasonOf } from "@/components/scan/reason";
import { Button } from "@/components/ui/Button";
import { FieldError, Input, Label } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { useToastWhen } from "@/components/ui/toast";
import type {
  SkillScanAnalysis,
  SkillScanSettings,
} from "@/server/domains/settings/models/skill-scan-policy";
import { saveSkillScanPolicy } from "../actions";
import type { SettingsActionState } from "../types";
import { ProviderFields } from "./ProviderFields";
import { ScannerCommand } from "./ScannerCommand";
import { SemanticConfirm, SemanticHint, scanDestination } from "./SemanticConfirm";
import { TimeoutField } from "./TimeoutField";

/** The fields of the scanner's setup (136): a change to any of them is something to save. */
const SETUP_FIELDS = new Set([
  "command",
  "provider",
  "model",
  "endpoint",
  "key",
  "timeout",
  "serviceUrl",
  "semanticServiceUrl",
]);

const ANALYSES: readonly SkillScanAnalysis[] = ["static", "semantic"];

/**
 * The security scan (135, 136): whether the scanner is set up, what it said last, the command
 * from the operator's list, the provider with its write-only key, the timeout, then the switch,
 * the item types and the analysis, and one Save. What the environment sets is shown, read-only.
 */
export const SkillScanForm = ({ settings }: { settings: SkillScanSettings }) => {
  const t = useTranslations("admin.settings.scan");
  const typeName = useTranslations("types.name");
  const [state, action, pending] = useActionState<SettingsActionState, FormData>(
    saveSkillScanPolicy,
    {},
  );
  useToastWhen(state, state.done);
  const { policy, scanner } = settings;
  const [enabled, setEnabled] = useState(policy.enabled);
  const [types, setTypes] = useState<readonly ItemType[]>(policy.types);
  const [analysis, setAnalysis] = useState<SkillScanAnalysis>(policy.analysis);
  // The score that blocks approval (137): empty for none. Digits only, as typed.
  const savedScore = settings.blockScore === null ? "" : String(settings.blockScore);
  const [blockScore, setBlockScore] = useState(savedScore);
  // Empty is none; otherwise a whole number from 1 to 100, said before Save (the server checks too).
  const blockScoreBad =
    blockScore !== "" && !(Number(blockScore) >= 1 && Number(blockScore) <= 100);
  const setup = scanner.setup;
  // With JavaScript, Save sends the form in a transition: React then leaves the fields as they
  // are, where a form action would reset them (a controlled select would show its first option
  // while the form still held another). Without JavaScript, the form's action posts as usual.
  const [, startTransition] = useTransition();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };
  // Each save that went through gives the provider's fields a fresh start: the typed key goes.
  const [saves, setSaves] = useState(0);
  useEffect(() => {
    if (state.done) setSaves((n) => n + 1);
  }, [state]);
  const [chosenProvider, setChosenProvider] = useState(setup?.stored.provider ?? "");
  // The model and endpoint as typed, so the analysis says where the files go before Save (#293).
  // The provider's fields start again from what's stored whenever `fieldsKey` changes (a save, or
  // new props after a refresh); so does this copy, in the same render, or the page would name a
  // host the fields no longer hold.
  const fieldsKey = `${setup?.stored.provider}|${setup?.stored.endpoint}|${setup?.stored.key}|${saves}`;
  const storedTyped = {
    model: setup?.stored.model ?? "",
    endpoint: setup?.stored.endpoint ?? "",
  };
  const [typed, setTyped] = useState(storedTyped);
  const [typedFor, setTypedFor] = useState(fieldsKey);
  if (typedFor !== fieldsKey) {
    setTypedFor(fieldsKey);
    setTyped(storedTyped);
  }
  const destination = scanDestination(setup, scanner.provider, {
    provider: chosenProvider,
    ...typed,
  });
  const savedDestination = scanDestination(setup, scanner.provider, {
    provider: setup?.stored.provider ?? "",
    model: setup?.stored.model ?? "",
    endpoint: setup?.stored.endpoint ?? "",
  });
  const [setupChanged, setSetupChanged] = useState(false);
  const unchanged =
    !setupChanged &&
    enabled === policy.enabled &&
    analysis === policy.analysis &&
    types.join(",") === policy.types.join(",") &&
    blockScore === savedScore;
  const toggle = (type: ItemType) =>
    setTypes(
      types.includes(type)
        ? types.filter((t) => t !== type)
        : ITEM_TYPES.filter((t) => t === type || types.includes(t)),
    );
  return (
    <form
      action={action}
      onSubmit={submit}
      aria-label={t("title")}
      className="grid gap-4"
      onChange={(event) => {
        // A field's change bubbles up here: the target is the field, not the form.
        const { name } = event.target as EventTarget & { name?: string };
        if (name && SETUP_FIELDS.has(name)) setSetupChanged(true);
      }}
    >
      <div className="grid gap-1">
        <h2 className="flex items-center gap-2 text-base font-semibold text-fg">
          {t("title")} <Help id="scan-settings" />
        </h2>
        <p className="text-sm text-muted">{t("intro")}</p>
      </div>

      {scanner.configured ? (
        <Notice kind="info" title={t("scanner.configured")}>
          {settings.lastVersion ? (
            <p>{t("scanner.lastVersion", { version: settings.lastVersion })}</p>
          ) : null}
        </Notice>
      ) : (
        <Notice kind="warn" title={t("scanner.missing.title")}>
          <p>{t("scanner.missing.body")}</p>
          <Help id="scan-container" />
        </Notice>
      )}
      {settings.lastError ? (
        <Notice kind="warn" title={t("scanner.lastError", reasonOf(settings.lastError))} />
      ) : null}
      {settings.runsStatic ? <Notice kind="warn" title={t("analysis.runsStatic")} /> : null}

      {setup ? (
        <>
          <section className="grid gap-2" aria-labelledby="scan-command-title">
            <h3 id="scan-command-title" className="text-sm font-semibold text-fg">
              {t("command.title")}
            </h3>
            <ScannerCommand
              key={`${setup.chosenCommand}`}
              setup={setup}
              services={scanner.services}
            />
          </section>
          <section className="grid gap-2" aria-labelledby="scan-provider-title">
            <h3 id="scan-provider-title" className="text-sm font-semibold text-fg">
              {t("provider.title")}
            </h3>
            <p className="text-sm text-muted">{t("provider.hint")}</p>
            <ProviderFields
              // A new instance once a save changes what's stored: the typed key goes.
              key={fieldsKey}
              setup={setup}
              provider={scanner.provider}
              chosen={chosenProvider}
              onChoose={(name) => {
                setChosenProvider(name);
                setSetupChanged(true);
              }}
              onEdit={() => setSetupChanged(true)}
              onDraft={setTyped}
              beside={
                <TimeoutField key={`${setup.timeoutFrom}${setup.timeoutSeconds}`} setup={setup} />
              }
            />
          </section>
        </>
      ) : null}

      <label className="flex items-start gap-2 text-sm text-fg">
        <input
          type="checkbox"
          name="enabled"
          checked={enabled}
          disabled={!scanner.configured && !enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          className="mt-0.5 size-4 accent-(--accent)"
        />
        <span className="grid gap-0.5">
          <span className="font-semibold">{t("enabled.label")}</span>
          <span className="text-muted">{t("enabled.hint")}</span>
        </span>
      </label>

      <fieldset className="grid gap-2" aria-describedby="scan-types-hint">
        <legend className="mb-1 text-sm font-semibold text-fg">{t("types.title")}</legend>
        <p id="scan-types-hint" className="text-sm text-muted">
          {t("types.hint")}
        </p>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {ITEM_TYPES.map((type) => (
            <label key={type} className="flex items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                name="types"
                value={type}
                checked={types.includes(type)}
                onChange={() => toggle(type)}
                className="size-4 accent-(--accent)"
              />
              {typeName(type)}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-semibold text-fg">{t("analysis.title")}</legend>
        {ANALYSES.map((choice) => {
          // Off without a provider, unless it's what's saved: then root can still go back to it.
          // A provider root picks in this form counts: the save sets it up before the analysis.
          const off =
            choice === "semantic" &&
            !scanner.provider &&
            !(setup?.providerFrom !== "environment" && chosenProvider) &&
            policy.analysis !== "semantic";
          return (
            <label key={choice} className="flex items-start gap-2 text-sm text-fg">
              <input
                type="radio"
                name="analysis"
                value={choice}
                checked={analysis === choice}
                disabled={off}
                onChange={() => setAnalysis(choice)}
                className="mt-0.5 size-4 accent-(--accent)"
              />
              <span className="grid gap-0.5">
                <span className="font-semibold">{t(`analysis.${choice}.label`)}</span>
                <span className="text-muted">
                  {choice === "semantic" ? (
                    <SemanticHint destination={destination} />
                  ) : (
                    t("analysis.static.hint")
                  )}
                </span>
              </span>
            </label>
          );
        })}
      </fieldset>
      <SemanticConfirm
        saved={policy.analysis}
        chosen={analysis}
        destination={destination}
        savedDestination={savedDestination}
      />

      <section className="grid gap-2" aria-labelledby="scan-block-title">
        <h3 id="scan-block-title" className="flex items-center gap-2 text-sm font-semibold text-fg">
          {t("blockScore.title")} <Help id="scan-threshold" />
        </h3>
        <p id="scan-block-score-hint" className="text-sm text-muted">
          {t("blockScore.hint")}
        </p>
        <div className="grid gap-1.5">
          <Label htmlFor="scan-block-score">{t("blockScore.label")}</Label>
          <div className="w-24">
            <Input
              id="scan-block-score"
              name="blockScore"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={3}
              value={blockScore}
              onChange={(event) => setBlockScore(event.target.value.replace(/\D/g, ""))}
              aria-invalid={blockScoreBad || undefined}
              aria-describedby="scan-block-score-hint scan-block-score-error"
            />
          </div>
          <FieldError id="scan-block-score-error">
            {blockScoreBad ? t("blockScore.range") : null}
          </FieldError>
        </div>
      </section>

      <FieldError id="scan-error">{state.error}</FieldError>
      <div>
        <Button
          type="submit"
          disabled={pending || unchanged || types.length === 0 || blockScoreBad}
        >
          {t("save")}
        </Button>
      </div>
    </form>
  );
};
