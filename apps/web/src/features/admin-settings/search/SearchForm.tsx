"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { Help } from "@/components/help/Help";
import { Button } from "@/components/ui/Button";
import { inputClasses, Label, selectClasses } from "@/components/ui/Field";
import { useKeptActionState } from "@/components/ui/kept-form";
import { Notice } from "@/components/ui/Notice";
import { useToastWhen } from "@/components/ui/toast";
import type { SearchEngineShown } from "@/server/domains/settings/models/search-engine";
import { saveSearchEngine } from "./actions";
import { engineKey } from "./failures";
import type { SearchFormState } from "./types";

// Listed here, not imported: the settings model seals credentials with node:crypto, which has no
// place in the browser.
const ENGINES = ["builtin", "opensearch", "elasticsearch", "solr"] as const;

/** One text field, its label and hint, marked when the last save refused it. */
const Field = ({
  name,
  label,
  hint,
  value,
  onChange,
  invalid,
  disabled = false,
  type = "text",
  placeholder,
}: {
  name: string;
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
  disabled?: boolean;
  type?: "text" | "password";
  placeholder?: string;
}) => (
  <div className="grid gap-1">
    <Label htmlFor={`search-${name}`}>{label}</Label>
    <input
      id={`search-${name}`}
      name={name}
      type={type}
      autoComplete={type === "password" ? "new-password" : "off"}
      spellCheck={false}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      aria-invalid={invalid || undefined}
      aria-describedby={hint ? `search-${name}-hint` : undefined}
      className={`${inputClasses} font-mono`}
    />
    {hint ? (
      <div id={`search-${name}-hint`} className="text-xs text-muted">
        {hint}
      </div>
    ) : null}
  </div>
);

/**
 * Admin › Settings › Search's setup (205): the engine, and for an external one its address, index
 * name and credentials. Credentials are write-only: the page only knows which kind is saved. A
 * part the environment sets is shown read-only and isn't sent. Copying the catalogue to another
 * engine or address asks first (the server says so); switching back to Built-in offers to delete
 * the external index. A plain form, so Save works without JavaScript.
 */
export const SearchForm = ({
  shown,
  initial = {},
}: {
  shown: SearchEngineShown;
  initial?: SearchFormState;
}) => {
  const t = useTranslations("admin.settings.search");
  const { state, action, pending, onSubmit } = useKeptActionState(saveSearchEngine, initial);
  const fresh = state !== initial;
  useToastWhen(state, fresh && state.done ? t(`done.${state.done}`) : null);
  const [v, setV] = useState({
    engine: shown.engine as string,
    url: shown.url ?? "",
    index: shown.indexFrom === "settings" ? shown.indexName : "",
    username: "",
    password: "",
    apiKey: "",
  });
  const set = (field: keyof typeof v) => (value: string) =>
    setV((now) => ({ ...now, [field]: value }));
  const invalid = (field: string) => state.field === field;
  const fixed = (from: string) => from === "environment";
  const external = v.engine !== "builtin";
  const takesKey = v.engine === "opensearch" || v.engine === "elasticsearch";
  const env = (variable: string) => t("fromEnvironment", { variable });
  // Cancel hides this answer's question; the next Save asks again.
  const [dismissed, setDismissed] = useState<SearchFormState | null>(null);
  const confirming = state.confirm && fresh && dismissed !== state ? state.confirm : null;
  return (
    <form
      action={action}
      onSubmit={onSubmit}
      aria-label={t("setup.title")}
      className="grid gap-5"
      noValidate
    >
      <div className="grid gap-1">
        <h2 className="flex items-center gap-1 text-base font-semibold text-fg">
          {t("setup.title")} <Help id="search-engine" />
        </h2>
        <p className="text-sm text-muted">{t("setup.intro")}</p>
      </div>
      {shown.invalidEnvironmentEngine ? (
        <Notice kind="warn" title={t("invalidEnvironmentEngine")} />
      ) : null}
      {shown.invalidEnvironmentIndex ? (
        <Notice kind="warn" title={t("invalidEnvironmentIndex")} />
      ) : null}
      {state.error && fresh ? <Notice kind="error" title={state.error} /> : null}

      <div className="grid max-w-sm gap-1">
        <Label htmlFor="search-engine">{t("engine.label")}</Label>
        <select
          id="search-engine"
          name="engine"
          value={v.engine}
          disabled={fixed(shown.engineFrom)}
          onChange={(event) => set("engine")(event.target.value)}
          aria-invalid={invalid("engine") || undefined}
          aria-describedby="search-engine-hint"
          className={selectClasses}
        >
          {ENGINES.map((engine) => (
            <option key={engine} value={engine}>
              {t(`engines.${engine}`)}
            </option>
          ))}
        </select>
        <div id="search-engine-hint" className="text-xs text-muted">
          {fixed(shown.engineFrom) ? env("RONNE_SEARCH_ENGINE") : t("engine.hint")}
        </div>
      </div>

      {external ? (
        <div className="grid gap-4">
          <Field
            name="url"
            label={t("url.label")}
            hint={fixed(shown.urlFrom) ? env("RONNE_SEARCH_URL") : t("url.hint")}
            value={v.url}
            onChange={set("url")}
            invalid={invalid("url")}
            disabled={fixed(shown.urlFrom)}
          />
          <Field
            name="index"
            label={v.engine === "solr" ? t("index.labelSolr") : t("index.label")}
            hint={
              fixed(shown.indexFrom)
                ? env("RONNE_SEARCH_INDEX")
                : t("index.hint", { name: shown.indexFrom === "default" ? shown.indexName : "" })
            }
            value={fixed(shown.indexFrom) ? shown.indexName : v.index}
            placeholder={shown.indexFrom === "default" ? shown.indexName : undefined}
            onChange={set("index")}
            invalid={invalid("index")}
            disabled={fixed(shown.indexFrom)}
          />
          <fieldset className="grid gap-3">
            <legend className="mb-1 text-sm font-semibold text-fg">{t("credentials.title")}</legend>
            <p className="text-sm text-muted">
              {fixed(shown.credentialsFrom)
                ? env("RONNE_SEARCH_USERNAME, RONNE_SEARCH_PASSWORD, RONNE_SEARCH_API_KEY")
                : t(`credentials.saved.${shown.credentials}`)}
            </p>
            {shown.credentials === "unreadable" && !fixed(shown.credentialsFrom) ? (
              <Notice kind="warn" title={t("credentials.unreadable")} />
            ) : null}
            {fixed(shown.credentialsFrom) ? null : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    name="username"
                    label={t("credentials.username")}
                    value={v.username}
                    onChange={set("username")}
                    invalid={invalid("credentials")}
                  />
                  <Field
                    name="password"
                    type="password"
                    label={t("credentials.password")}
                    value={v.password}
                    onChange={set("password")}
                    invalid={invalid("credentials")}
                  />
                </div>
                {takesKey ? (
                  <Field
                    name="apiKey"
                    type="password"
                    label={t("credentials.apiKey")}
                    value={v.apiKey}
                    onChange={set("apiKey")}
                    invalid={invalid("credentials")}
                  />
                ) : null}
                <p className="text-xs text-muted">{t("credentials.hint")}</p>
                {shown.credentials !== "none" ? (
                  <label className="flex items-center gap-2 text-sm text-fg">
                    <input type="checkbox" name="removeCredentials" value="on" />
                    {t("credentials.remove")}
                  </label>
                ) : null}
              </>
            )}
          </fieldset>
        </div>
      ) : shown.engine !== "builtin" && !fixed(shown.engineFrom) ? (
        <div className="grid gap-1">
          <label className="flex items-center gap-2 text-sm text-fg">
            <input
              type="checkbox"
              name="deleteIndex"
              value="on"
              aria-describedby="search-delete-hint"
            />
            {t("deleteIndex.label", { engine: t(`engines.${shown.engine}`) })}
          </label>
          <p id="search-delete-hint" className="text-xs text-muted">
            {t("deleteIndex.hint")}
          </p>
        </div>
      ) : null}

      {confirming ? (
        <Notice
          kind="warn"
          title={t("confirm.title", {
            engine: t(`engines.${engineKey(confirming.engine)}`),
            host: confirming.host,
          })}
        >
          <p className="mt-1">{t("confirm.body")}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button type="submit" name="confirm" value="yes" loading={pending}>
              {t("confirm.button")}
            </Button>
            <Button variant="secondary" onClick={() => setDismissed(state)}>
              {t("confirm.cancel")}
            </Button>
          </div>
        </Notice>
      ) : (
        <div>
          <Button type="submit" loading={pending}>
            {t("save")}
          </Button>
        </div>
      )}
    </form>
  );
};
