"use client";

import { useTranslations } from "next-intl";
import { Notice } from "@/components/ui/Notice";
import type {
  ScanSetupShown,
  SkillScanAnalysis,
  SkillScanner,
} from "@/server/domains/settings/models/skill-scan-policy";

/** Where a semantic scan sends the files: the provider, its model, and the host, when known. */
export type ScanDestination = { name: string; model: string | null; host: string | null };

/** What the provider's fields hold, as typed. */
export type ProviderDraft = { provider: string; model: string; endpoint: string };

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
};

/**
 * Where the files go as the form stands (#293): the environment's provider as the server reads it,
 * or the one root picks in the form, with the host of the endpoint typed or the provider's own.
 * None when no provider is picked, or root can't pick one here and none is set on the server.
 */
export const scanDestination = (
  setup: ScanSetupShown | undefined,
  provider: SkillScanner["provider"],
  draft: ProviderDraft,
): ScanDestination | null => {
  if (!setup || setup.providerFrom === "environment") return provider;
  const info = setup.providers.find((p) => p.name === draft.provider);
  if (!info) return null;
  const endpoint = info.hasEndpoint ? draft.endpoint.trim() : "";
  const host = endpoint ? hostOf(endpoint) : info.needsEndpoint ? null : info.defaultHost;
  return { name: info.name, model: draft.model.trim() || null, host };
};

/**
 * Root is about to send the files somewhere new: semantic chosen where it wasn't saved, or saved
 * but now with another provider or host. A new model at the same host is the same place.
 */
export const confirmsSemantic = (
  saved: SkillScanAnalysis,
  chosen: SkillScanAnalysis,
  destination: ScanDestination | null,
  savedDestination: ScanDestination | null,
): boolean =>
  chosen === "semantic" &&
  destination !== null &&
  (saved !== "semantic" ||
    savedDestination === null ||
    savedDestination.name !== destination.name ||
    savedDestination.host !== destination.host);

/** The warning, naming the provider and the host the files will go to (135, #293). */
export const SemanticConfirm = ({
  saved,
  chosen,
  destination,
  savedDestination,
}: {
  saved: SkillScanAnalysis;
  chosen: SkillScanAnalysis;
  destination: ScanDestination | null;
  savedDestination: ScanDestination | null;
}) => {
  const t = useTranslations("admin.settings.scan");
  if (!destination || !confirmsSemantic(saved, chosen, destination, savedDestination)) return null;
  return (
    <Notice
      kind="warn"
      title={
        destination.host
          ? t("analysis.warning", { provider: destination.name, host: destination.host })
          : t("analysis.warningNoHost", { provider: destination.name })
      }
    />
  );
};

/** The Static and semantic choice's text: where the files go, or that they'd leave the server. */
export const SemanticHint = ({ destination }: { destination: ScanDestination | null }) => {
  const t = useTranslations("admin.settings.scan");
  if (!destination) return t("analysis.semantic.hint");
  if (!destination.host) return t("analysis.semantic.sendsNoHost", { provider: destination.name });
  return destination.model
    ? t("analysis.semantic.sends", {
        provider: destination.name,
        model: destination.model,
        host: destination.host,
      })
    : t("analysis.semantic.sendsNoModel", {
        provider: destination.name,
        host: destination.host,
      });
};
