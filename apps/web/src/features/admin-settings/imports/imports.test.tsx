// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_IMPORT_POLICY } from "@/server/domains/settings/models/import-policy";

vi.mock("./actions", () => ({ saveImports: vi.fn() }));
const { ImportsForm } = await import("./ImportsForm");
const { importsInputFrom } = await import("./imports-input");
const { addHosts } = await import("./HostChips");
const { inLocale } = await import("@/test/intl");
const { englishLeaks } = await import("@/test/english-leak");

const LICENCES = [
  { id: "MIT", name: "MIT License", kind: "permissive" as const },
  { id: "CC0-1.0", name: "Creative Commons Zero v1.0 Universal", kind: "public-domain" as const },
  { id: "GPL-3.0-only", name: "GNU General Public License v3.0", kind: "copyleft" as const },
  {
    id: "CC-BY-NC-4.0",
    name: "Creative Commons Attribution-NonCommercial 4.0",
    kind: "non-commercial" as const,
  },
];
/** Whether the input with this value is checked, whatever the attributes' order. */
const checked = (html: string, value: string) =>
  /checked=""/.test(html.match(new RegExp(`<input[^>]*value="${value}"[^>]*>`))?.[0] ?? "");
const form = (policy = DEFAULT_IMPORT_POLICY) => (
  <ImportsForm policy={policy} licences={LICENCES} />
);

describe("Admin › Settings › Imports (154)", () => {
  it("starts as every instance does: off, creators, GitHub and GitLab, notes on", () => {
    const html = renderToStaticMarkup(form());
    expect(html).toMatch(/id="imports-enabled"[^>]*type="checkbox"(?![^>]*checked)/);
    expect(checked(html, "creators")).toBe(true);
    expect(html).toContain("github.com\ngitlab.com");
    expect(html).toMatch(/id="imports-notes"[^>]*checked=""/);
  });

  it("groups the licences by kind, says what each kind means, and ticks the listed ones", () => {
    const html = renderToStaticMarkup(form());
    expect(html).toContain("Permissive");
    expect(html).toContain("Forbids commercial use");
    expect(checked(html, "MIT")).toBe(true);
    expect(checked(html, "GPL-3.0-only")).toBe(false);
  });

  it("shows the hosts as chips, each with a button that removes it, and posts them one a line", () => {
    const html = renderToStaticMarkup(form());
    expect(html).toMatch(/<li[^>]*>github\.com<button[^>]*aria-label="Remove github\.com"/);
    expect(html).toMatch(/<li[^>]*>gitlab\.com<button[^>]*aria-label="Remove gitlab\.com"/);
    expect(html).toMatch(/<input type="hidden" name="hosts" value="github\.com\ngitlab\.com"/);
    expect(html).toMatch(/id="imports-hosts"[^>]*placeholder="Add a host"/);
  });

  it("says when there are no hosts at all", () => {
    const html = renderToStaticMarkup(form({ ...DEFAULT_IMPORT_POLICY, hosts: [] }));
    expect(html).toContain("No hosts: nothing can be fetched.");
  });

  it("turns what root types or pastes into hosts, once each, and an address into its host", () => {
    expect(addHosts(["github.com"], "GitLab.com, git.acme.internal:8443\ngithub.com")).toEqual([
      "github.com",
      "gitlab.com",
      "git.acme.internal:8443",
    ]);
    expect(addHosts([], "https://GitHub.com/acme/skills.git")).toEqual(["github.com"]);
    expect(addHosts([], "ssh://git@git.acme.internal:2222/team/repo")).toEqual([
      "git.acme.internal:2222",
    ]);
    expect(addHosts(["a.com"], "   ")).toEqual(["a.com"]);
  });

  it("folds the licences with conditions away, open when one is allowed or an id is typed", () => {
    const folded = renderToStaticMarkup(
      form({ ...DEFAULT_IMPORT_POLICY, licences: ["MIT", "CC0-1.0"] }),
    );
    expect(folded).toMatch(/<details(?![^>]*\bopen\b)[^>]*>/);
    expect(folded).toContain("Licences with conditions");
    expect(folded).toContain("0 of 2 allowed");
    expect(folded).toContain("2 allowed.");
    const gpl = renderToStaticMarkup(
      form({ ...DEFAULT_IMPORT_POLICY, licences: ["MIT", "GPL-3.0-only"] }),
    );
    expect(gpl).toMatch(/<details[^>]*\bopen=""/);
    expect(gpl).toContain("1 of 2 allowed");
    expect(gpl).toContain("2 allowed.");
    expect(gpl).not.toContain("0 of 2");
    const typed = renderToStaticMarkup(
      form({ ...DEFAULT_IMPORT_POLICY, licences: ["LicenseRef-acme"] }),
    );
    expect(typed).toMatch(/<details[^>]*\bopen=""/);
  });

  it("shows each licence by its SPDX id and reads out its full name", () => {
    const html = renderToStaticMarkup(form());
    expect(html).toMatch(/title="MIT License"/);
    expect(html).toContain('<span class="sr-only"> (MIT License)</span>');
  });

  it("keeps the ids root typed that the list doesn't name, in their own field", () => {
    const html = renderToStaticMarkup(
      form({ ...DEFAULT_IMPORT_POLICY, licences: ["MIT", "LicenseRef-acme"] }),
    );
    expect(html).toMatch(/id="imports-licences-other"[^>]*value="LicenseRef-acme"/);
  });

  it("posts the ticked and typed licences as one list, and an expression as typed", () => {
    const data = new FormData();
    data.set("enabled", "on");
    data.set("who", "moderators");
    data.set("hosts", "github.com");
    data.append("licences", "MIT");
    data.append("licences", "ISC");
    data.set("licencesOther", "LicenseRef-acme, LicenseRef-b");
    expect(importsInputFrom(data)).toEqual({
      enabled: true,
      who: "moderators",
      hosts: "github.com",
      licences: ["MIT", "ISC", "LicenseRef-acme", "LicenseRef-b"],
      permissionNotes: false,
    });
    data.set("licencesOther", "MIT OR GPL-3.0");
    expect(importsInputFrom(data).licences).toBe("MIT OR GPL-3.0");
  });

  it("reads in Portuguese and French with no English left", async () => {
    for (const locale of ["pt", "fr"] as const) {
      // Licence names are proper names, the same in every language: one without English words.
      const html = inLocale(locale, () =>
        renderToStaticMarkup(
          <ImportsForm policy={DEFAULT_IMPORT_POLICY} licences={[LICENCES[0] as never]} />,
        ),
      );
      expect(await englishLeaks(["admin"], locale, html), locale).toEqual([]);
    }
  });
});
