"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { useKeptActionState } from "@/components/ui/kept-form";
import { Notice } from "@/components/ui/Notice";
import { useToastWhen } from "@/components/ui/toast";
import { rebuildSearchEngine, testSearchEngine } from "./actions";
import { engineKey, failureKey } from "./failures";
import type { SearchRebuildState, SearchTestState } from "./types";

/**
 * Test connection and Rebuild (205), on the external engine saved. Test asks the engine for its
 * version and whose index it holds; Rebuild builds the index again from the database, the built-in
 * engine answering meanwhile, offered once the external one answers.
 */
export const SearchActions = ({
  engine,
  answering,
  initialTest = {},
  initialRebuild = {},
}: {
  /** The engine saved: Test connection asks it. */
  engine: string;
  /** Whether the external engine answers searches now: only then is there an index to rebuild. */
  answering: boolean;
  initialTest?: SearchTestState;
  initialRebuild?: SearchRebuildState;
}) => {
  const t = useTranslations("admin.settings.search");
  const test = useKeptActionState(testSearchEngine, initialTest);
  const rebuild = useKeptActionState(rebuildSearchEngine, initialRebuild);
  useToastWhen(
    rebuild.state,
    rebuild.state !== initialRebuild && rebuild.state.done
      ? t(`rebuild.done.${rebuild.state.done}`)
      : null,
  );
  const result = test.state.result;
  const name = t(`engines.${engineKey(engine)}`);
  return (
    <div className="grid gap-6">
      <form
        action={test.action}
        onSubmit={test.onSubmit}
        aria-label={t("test.title")}
        className="grid gap-3"
      >
        <div className="grid gap-1">
          <h2 className="text-base font-semibold text-fg">{t("test.title")}</h2>
          <p className="text-sm text-muted">{t("test.intro", { engine: name })}</p>
        </div>
        {result?.ok ? (
          <Notice
            kind={result.supported && result.index !== "foreign" ? "info" : "error"}
            title={
              result.supported
                ? t("test.answered", { engine: name, version: result.version })
                : t("test.unsupported", { engine: name, version: result.version })
            }
          >
            <p className="mt-1">
              {/* Solr's collection is the operator's: Ronne adds its fields, never creates it. */}
              {t(
                `test.index.${result.index === "missing" && engine === "solr" ? "missingSolr" : result.index}`,
              )}
            </p>
          </Notice>
        ) : null}
        {result && !result.ok ? (
          <Notice
            kind="error"
            title={t("test.failed", {
              reason:
                result.kind === "builtin"
                  ? t("test.builtin")
                  : t(`failures.${failureKey(result.kind)}`),
            })}
          />
        ) : null}
        <div>
          <Button type="submit" variant="secondary" loading={test.pending}>
            {t("test.button")}
          </Button>
        </div>
      </form>

      {answering ? (
        <form
          action={rebuild.action}
          onSubmit={rebuild.onSubmit}
          aria-label={t("rebuild.title")}
          className="grid gap-3"
        >
          <div className="grid gap-1">
            <h2 className="text-base font-semibold text-fg">{t("rebuild.title")}</h2>
            <p className="text-sm text-muted">{t("rebuild.intro", { engine: name })}</p>
          </div>
          <div>
            <Button type="submit" variant="secondary" loading={rebuild.pending}>
              {t("rebuild.button")}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
};
