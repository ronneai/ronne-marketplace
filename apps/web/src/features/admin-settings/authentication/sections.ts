/**
 * Admin › Settings › Authentication in sub-tabs (192, owner 2026-11-29), each its own address
 * (`&section=`): the panels each one holds, by the id that is also the panel's anchor.
 */
export const AUTH_SECTIONS = [
  { id: "overview", panels: ["sign-in-methods"] },
  { id: "providers", panels: ["identity-providers"] },
  { id: "accounts", panels: ["who-may-create-accounts", "self-registration"] },
  { id: "passwords", panels: ["password-sign-in", "forgot-password", "breached-passwords"] },
  { id: "two-factor", panels: ["two-factor"] },
  { id: "tokens", panels: ["access-tokens"] },
] as const;

export type AuthSection = (typeof AUTH_SECTIONS)[number]["id"];

/** The sub-tab `section` asks for; a missing or unknown one is Overview. */
export const authSection = (section: string | undefined): AuthSection =>
  AUTH_SECTIONS.find((s) => s.id === section)?.id ?? "overview";

/** A sub-tab's address, with a panel's anchor when given. */
export const authHref = (section: AuthSection, panel?: string) =>
  `/admin/settings?tab=authentication${section === "overview" ? "" : `&section=${section}`}${panel ? `#${panel}` : ""}`;

/** The sub-tab that holds a panel, for an old link's anchor (`#self-registration`). */
export const sectionOfPanel = (panel: string): AuthSection | null =>
  AUTH_SECTIONS.find((s) => (s.panels as readonly string[]).includes(panel))?.id ?? null;

/**
 * Where an Overview address with an old anchor goes (`#self-registration` → Accounts' panel), or
 * null when the anchor is Overview's own, or no panel's.
 */
export const anchorTarget = (hash: string): string | null => {
  const panel = hash.replace(/^#/, "");
  const section = panel ? sectionOfPanel(panel) : null;
  return section && section !== "overview" ? authHref(section, panel) : null;
};
