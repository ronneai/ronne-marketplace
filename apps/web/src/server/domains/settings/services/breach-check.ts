import { retryOnDeadlock } from "../../../db/locks";
import { requirePermission } from "../../identity/models/permissions";
import {
  BREACH_CHECK_KEYS,
  type BreachCheckPolicy,
  breachCheckPolicyFromRows,
} from "../models/breach-check-policy";
import type { SettingsRepository } from "../repositories/settings-repository";
import type { SettingsActor, SettingsDeps } from "./settings";

/** The range check's setting as stored (196): no permission check, as every password check reads it. */
export const breachCheckPolicy = async (repo: SettingsRepository): Promise<BreachCheckPolicy> =>
  breachCheckPolicyFromRows(
    (await repo.get(BREACH_CHECK_KEYS.enabled))?.value,
    (await repo.get(BREACH_CHECK_KEYS.lastFailedAt))?.value,
  );

/** When the range check last failed, for the status line beside the switch (196). */
export const recordBreachCheckFailure = async (repo: SettingsRepository, at: Date): Promise<void> =>
  repo.set(BREACH_CHECK_KEYS.lastFailedAt, at.toISOString(), null, at);

/** The setting and its status on the Authentication tab (196): root only. */
export const breachCheckSettings = async (
  deps: SettingsDeps,
  actor: SettingsActor,
): Promise<BreachCheckPolicy> => {
  requirePermission(actor.user, "settings.manage");
  return breachCheckPolicy(deps.repo);
};

/**
 * Root turns Have I Been Pwned's range check on or off (196). Nothing blocks it: the offline list
 * always applies, and a check that can't reach the service fails open. A compare-and-set, so of
 * two saves at once only one changes it and is audited, as `settings.breach_check_changed` with
 * the old and new value. Turning it off or on again keeps the last failure's time: the status
 * line says when the service last didn't answer.
 */
export const setBreachCheckPolicy = async (
  deps: SettingsDeps,
  actor: SettingsActor,
  input: { enabled?: unknown },
): Promise<{ changed: boolean }> => {
  requirePermission(actor.user, "settings.manage");
  const enabled = input.enabled === true || input.enabled === "on";
  const at = (deps.now ?? (() => new Date()))();
  return retryOnDeadlock(() =>
    deps.repo.transaction(async (repo) => {
      const stored = (await repo.get(BREACH_CHECK_KEYS.enabled))?.value ?? null;
      const from = stored === "on";
      if (from === enabled) return { changed: false };
      const by = actor.user?.id ?? null;
      if (
        !(await repo.compareAndSet(
          BREACH_CHECK_KEYS.enabled,
          stored,
          enabled ? "on" : "off",
          by,
          at,
        ))
      )
        return { changed: false };
      await repo.recordAudit(
        {
          actorId: by,
          action: "settings.breach_check_changed",
          target: { type: "instance" },
          metadata: { from, to: enabled },
          ipAddress: actor.ip,
        },
        at,
      );
      return { changed: true };
    }),
  );
};
