import type { ImportSettingsInput } from "@/server/domains/settings/services/imports";

/**
 * What the Imports form posts, as the save reads it (154): the licences ticked in the list and any
 * other SPDX ids typed beside them, one list.
 */
export const importsInputFrom = (form: FormData): ImportSettingsInput => {
  const ticked = form.getAll("licences").filter((id): id is string => typeof id === "string");
  const other = form.get("licencesOther");
  const typed =
    typeof other === "string"
      ? other
          .split(/[\s,;]+/)
          .map((id) => id.trim())
          .filter((id) => id !== "")
      : [];
  // An expression typed among the other ids is refused whole, as the service reads typed text.
  const operator = typed.some((id) => ["and", "or", "with"].includes(id.toLowerCase()));
  return {
    enabled: form.get("enabled") === "on",
    who: form.get("who"),
    hosts: form.get("hosts") ?? "",
    licences: operator && typeof other === "string" ? other : [...ticked, ...typed],
    permissionNotes: form.get("permissionNotes") === "on",
  };
};
