import { describe, expect, it } from "vitest";
import { AUTH_SECTIONS, anchorTarget, authHref, authSection, sectionOfPanel } from "./sections";

describe("Authentication's sub-tabs (192)", () => {
  it("gives each its own address, Overview the tab's own", () => {
    expect(authHref("overview")).toBe("/admin/settings?tab=authentication");
    expect(authHref("accounts", "self-registration")).toBe(
      "/admin/settings?tab=authentication&section=accounts#self-registration",
    );
  });

  it("falls back to Overview for a missing or unknown section", () => {
    expect(authSection(undefined)).toBe("overview");
    expect(authSection("nope")).toBe("overview");
    expect(authSection("tokens")).toBe("tokens");
  });

  it("puts every panel in exactly one sub-tab, and finds it from an old anchor", () => {
    const panels = AUTH_SECTIONS.flatMap((s) => [...s.panels]);
    expect(new Set(panels).size).toBe(panels.length);
    for (const s of AUTH_SECTIONS)
      for (const panel of s.panels) expect(sectionOfPanel(panel)).toBe(s.id);
    expect(sectionOfPanel("nope")).toBeNull();
  });

  it("moves an old anchor on to the sub-tab that holds its panel", () => {
    expect(anchorTarget("#self-registration")).toBe(
      "/admin/settings?tab=authentication&section=accounts#self-registration",
    );
    expect(anchorTarget("#access-tokens")).toBe(
      "/admin/settings?tab=authentication&section=tokens#access-tokens",
    );
    expect(anchorTarget("#sign-in-methods")).toBeNull();
    expect(anchorTarget("#nope")).toBeNull();
    expect(anchorTarget("")).toBeNull();
  });
});
