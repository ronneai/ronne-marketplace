import { retryOnDeadlock } from "../../../db/locks";
import { requirePermission } from "../../identity/models/permissions";
import { InvalidImportSettingError, StaleImportSettingsError } from "../exceptions/errors";
import {
  IMPORT_KEYS,
  type ImportPolicy,
  type ImportWho,
  importPolicyFromRows,
  importPolicyRows,
  parseImportHosts,
  parseImportLicences,
} from "../models/import-policy";
import type { SettingsRepository } from "../repositories/settings-repository";
import type { SettingsActor, SettingsDeps } from "./settings";

/** The Imports policy as stored: no permission check, as the import page and the importer read it. */
export const importPolicy = async (repo: SettingsRepository): Promise<ImportPolicy> => {
  const keys = Object.entries(IMPORT_KEYS) as [keyof typeof IMPORT_KEYS, string][];
  const rows = await Promise.all(keys.map(([, key]) => repo.get(key)));
  return importPolicyFromRows(
    Object.fromEntries(keys.map(([name], i) => [name, rows[i]?.value ?? null])),
  );
};

/** The Imports panel (154): root only. */
export const importSettings = async (
  deps: SettingsDeps,
  actor: SettingsActor,
): Promise<ImportPolicy> => {
  requirePermission(actor.user, "settings.manage");
  return importPolicy(deps.repo);
};

export type ImportSettingsInput = {
  enabled?: unknown;
  who?: unknown;
  /** The hosts as root typed them, one a line or separated by commas or spaces. */
  hosts?: unknown;
  /** The SPDX ids root ticked or typed. */
  licences?: unknown;
  permissionNotes?: unknown;
};

const on = (value: unknown) => value === true || value === "on";

/** What the audit keeps of a policy: every setting (none is secret). */
const summary = (p: ImportPolicy) => ({
  enabled: p.enabled,
  who: p.who,
  hosts: [...p.hosts],
  licences: [...p.licences],
  permissionNotes: p.permissionNotes,
});

/**
 * Root saves the Imports settings (154). `who` is one of the three; hosts are checked one by one
 * (`parseImportHost`), at most 100 and 4,000 characters; licences are SPDX ids, never an
 * expression, at most 100 and 3,000 characters, in SPDX's spelling of the form root chose. An
 * empty host or licence list is allowed: imports then find nothing to fetch or
 * nothing to let in. Only a change is saved and audited, as `settings.imports_changed` with the
 * old and new settings.
 */
export const setImportPolicy = async (
  deps: SettingsDeps,
  actor: SettingsActor,
  input: ImportSettingsInput,
): Promise<{ changed: boolean }> => {
  requirePermission(actor.user, "settings.manage");
  const who = input.who;
  if (who !== "creators" && who !== "moderators" && who !== "root")
    throw new InvalidImportSettingError("who");
  // A list arrives as the text root typed, or (licences) as the ids ticked; anything else is refused.
  if (input.hosts !== undefined && typeof input.hosts !== "string")
    throw new InvalidImportSettingError("hosts");
  const hosts = parseImportHosts(input.hosts ?? "");
  if ("invalid" in hosts) throw new InvalidImportSettingError("hosts", hosts.invalid);
  if ("tooMany" in hosts) throw new InvalidImportSettingError("hosts");
  const licenceInput = input.licences ?? [];
  if (
    typeof licenceInput !== "string" &&
    !(Array.isArray(licenceInput) && licenceInput.every((id) => typeof id === "string"))
  )
    throw new InvalidImportSettingError("licences");
  // Typed, the ids are separated by commas, spaces or lines; an expression (`MIT OR GPL-3.0`) is
  // refused whole rather than split into the licences it names.
  if (typeof licenceInput === "string") {
    const words = licenceInput.split(/[\s,;()]+/).filter((word) => word !== "");
    if (words.some((word) => ["and", "or", "with"].includes(word.toLowerCase())))
      throw new InvalidImportSettingError("licences", licenceInput.trim());
  }
  const typed: string[] =
    typeof licenceInput === "string" ? licenceInput.split(/[\s,;]+/) : licenceInput;
  const licences = parseImportLicences(typed);
  if ("invalid" in licences) throw new InvalidImportSettingError("licences", licences.invalid);
  if ("tooMany" in licences) throw new InvalidImportSettingError("licences");

  const to: ImportPolicy = {
    enabled: on(input.enabled),
    who: who satisfies ImportWho,
    hosts: hosts.hosts,
    licences: licences.licences,
    permissionNotes: on(input.permissionNotes),
  };
  const at = (deps.now ?? (() => new Date()))();
  // Saves at once may deadlock on MySQL and MariaDB (the first save's inserts): tried again, when
  // the compare-and-set then refuses the one that lost (as password reset does, 194).
  return retryOnDeadlock(() =>
    deps.repo.transaction(async (repo) => {
      // Each row is read once, and the same value is compared when it's written: of two saves at
      // once, one lands and the other is refused, so the audit's `from` is what a save replaced.
      const names = Object.entries(IMPORT_KEYS) as [keyof typeof IMPORT_KEYS, string][];
      const stored = await Promise.all(names.map(([, key]) => repo.get(key)));
      const raw = Object.fromEntries(names.map(([, key], i) => [key, stored[i]?.value ?? null]));
      const from = importPolicyFromRows(
        Object.fromEntries(names.map(([name, key]) => [name, raw[key] ?? null])),
      );
      const fromRows = importPolicyRows(from);
      const toRows = importPolicyRows(to);
      if (Object.keys(toRows).every((key) => fromRows[key] === toRows[key]))
        return { changed: false };
      const by = actor.user?.id ?? null;
      // Every row, changed or not, so a save that changed another setting at the same time is seen.
      for (const [key, value] of Object.entries(toRows))
        if (!(await repo.compareAndSet(key, raw[key] ?? null, value, by, at)))
          throw new StaleImportSettingsError();
      await repo.recordAudit(
        {
          actorId: by,
          action: "settings.imports_changed",
          target: { type: "instance" },
          metadata: { from: summary(from), to: summary(to) },
          ipAddress: actor.ip,
        },
        at,
      );
      return { changed: true };
    }),
  );
};
