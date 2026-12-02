// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type {
  SourceRow,
  SourceSummary,
  SourceView,
} from "@/server/domains/imports/services/sources";

vi.mock("./actions", () => ({ refreshSourceAction: vi.fn() }));
const { SourcesTable } = await import("./SourcesTable");
const { OpenRepository, ReadLine, SourceItems } = await import("./SourceItems");
const { RefreshButton } = await import("./RefreshButton");
const { inLocale } = await import("@/test/intl");
const { englishLeaks } = await import("@/test/english-leak");

const READ_AT = new Date("2026-12-02T10:42:00.000Z");
const SUMMARY: SourceSummary = {
  id: "01SRC",
  name: "skills",
  host: "github.com",
  path: "/acme/skills.git",
  webUrl: "https://github.com/acme/skills",
  branch: "main",
  readAt: READ_AT,
  commit: "3f2a9c1e0b6d4a7f8c9e1d2b3a4f5e6d7c8b9a0f",
  lastError: null,
  lastErrorAt: null,
  counts: { total: 3, byType: { skill: 2, agent: 1 }, importable: 2, imported: 1 },
};

const row = (over: Partial<SourceRow>): SourceRow => ({
  key: "skill:skills/pdf",
  type: "skill",
  format: "agent-skills",
  path: "skills/pdf",
  plugin: null,
  name: "pdf",
  needsDescription: false,
  verdict: { importable: true, license: "MIT", setAside: [] },
  state: "can",
  changed: false,
  noteWouldAdmit: false,
  selectable: true,
  imports: [],
  webUrl: null,
  ...over,
});

const ROWS: SourceRow[] = [
  row({ webUrl: "https://github.com/acme/skills/tree/main/skills/pdf" }),
  row({
    key: "skill:skills/raw",
    path: "skills/raw",
    name: "raw",
    verdict: { importable: false, reason: "none" },
    state: "cant",
    selectable: false,
  }),
  row({
    key: "agent:agents/gpl.md",
    type: "agent",
    path: "agents/gpl.md",
    name: "gpl",
    verdict: {
      importable: false,
      reason: "not-listed",
      license: "GPL-3.0-only",
      missing: ["GPL-3.0-only"],
      setAside: [],
    },
    state: "cant",
    selectable: false,
  }),
  row({
    key: "skill:skills/docx",
    path: "skills/docx",
    name: "docx",
    state: "imported",
    changed: true,
    imports: [
      {
        submissionId: "01SUB",
        status: "approved",
        workspace: "global",
        scope: "team",
        name: "docx",
        item: { workspace: "global", scope: "team", name: "docx" },
        changed: true,
      },
    ],
  }),
];

const VIEW: SourceView = {
  root: false,
  source: SUMMARY,
  rows: ROWS,
  page: 1,
  pages: 1,
  matching: 4,
  filters: { type: null, state: null, q: "" },
  facets: { types: { skill: 3, agent: 1 }, states: { can: 1, cant: 2, imported: 1, changed: 1 } },
  gone: [],
};

const html = (view: Partial<SourceView> = {}) =>
  renderToStaticMarkup(<SourceItems view={{ ...VIEW, ...view }} />);

describe("the sources page (201)", () => {
  it("says there's nothing yet, and only root gets the link to Git repositories", () => {
    const member = renderToStaticMarkup(<SourcesTable sources={[]} root={false} />);
    expect(member).toContain("No repositories to import from yet.");
    expect(member).not.toContain("/admin/settings?tab=git");
    const root = renderToStaticMarkup(<SourcesTable sources={[]} root={true} />);
    expect(root).toContain('href="/admin/settings?tab=git"');
  });

  it("lists each source with where it is, its last read and what it holds", () => {
    const out = renderToStaticMarkup(
      <SourcesTable
        sources={[
          SUMMARY,
          {
            ...SUMMARY,
            id: "01NEW",
            name: "fresh",
            readAt: null,
            commit: null,
            counts: null,
            lastError: "refused",
            lastErrorAt: READ_AT,
          },
        ]}
        root={false}
      />,
    );
    const page = document.createElement("div");
    page.innerHTML = out;
    const headers = [...page.querySelectorAll("th")].map((th) => th.textContent);
    expect(headers).toEqual([
      "Repository",
      "Address",
      "Branch",
      "Last read",
      "Items",
      "Can be imported",
      "Imported",
    ]);
    // One line a source: every cell's text, in order.
    const cells = (index: number) =>
      [...(page.querySelectorAll("tbody tr")[index]?.querySelectorAll("td") ?? [])].map((td) =>
        td.textContent?.replace(/\s+/g, " ").trim(),
      );
    expect(page.querySelector('a[href="/sources/01SRC"]')?.textContent).toBe("skills");
    expect(cells(0).slice(1, 3)).toEqual(["github.com/acme/skills.git", "main"]);
    expect(cells(0)[3]).toMatch(/ · 3f2a9c1$/);
    expect(cells(0).slice(4)).toEqual(["3", "2", "1"]);
    // Never read and failed: the badge, no counts; the source's page says why.
    expect(cells(1).slice(3)).toEqual(["Not read yetRead failed", "", "", ""]);
    expect(out).not.toContain("the host refused");
  });
});

describe("a source (201)", () => {
  it("shows each item's licence and state, and links what an import became", () => {
    const out = html();
    // When it was read is in the header, under Refresh.
    expect(out).not.toContain("Read <time");
    expect(out).toContain("Licence: MIT");
    expect(out).toContain("No licence found: its author hasn&#x27;t allowed reuse.");
    expect(out).toContain("GPL-3.0-only isn&#x27;t on this instance&#x27;s list.");
    expect(out).toContain("Can be imported");
    expect(out).toContain("Can&#x27;t be imported");
    expect(out).toContain("Imported");
    expect(out).toContain("Update available");
    // Teal where there's something to import, the soft fill for what's here, amber for what can't.
    const page = document.createElement("div");
    page.innerHTML = out;
    const tone = (text: string) =>
      [...page.querySelectorAll("tbody span")].find(
        (badge) => badge.children.length === 0 && badge.textContent === text,
      )?.className;
    expect(tone("Can be imported")).toContain("bg-accent-strong");
    expect(tone("Update available")).toContain("bg-accent-strong");
    expect(tone("Imported")).toContain("bg-tint");
    expect(tone("Can't be imported")).toContain("bg-warning-subtle");
    expect(out).toContain('href="/submissions/01SUB"');
    expect(out).toContain("Imported as @team/docx");
    expect(out).toContain('href="/items/team/docx"');
    expect(out).not.toContain("A permission note would let it in.");
  });

  it("links an item on its host beside its path, when the host is one Ronne knows", () => {
    const page = document.createElement("div");
    page.innerHTML = html();
    const link = page.querySelector(
      'a[aria-label="Open skills/pdf on its host (opens in a new tab)"]',
    ) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("https://github.com/acme/skills/tree/main/skills/pdf");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener noreferrer");
    expect(link.closest("td")?.textContent).toBe("skills/pdf");
    // Without a link (an unknown host), just the name.
    expect(page.querySelector('a[aria-label^="Open skills/raw"]')).toBeNull();
  });

  it("sends the ticked items to /import, the ones this person can't import not tickable", () => {
    const page = document.createElement("div");
    page.innerHTML = html();
    const form = page.querySelector('form[action="/import"]') as HTMLFormElement;
    expect(form.method).toBe("get");
    expect((form.querySelector('input[name="source"]') as HTMLInputElement).value).toBe("01SRC");
    const box = (path: string) =>
      form.querySelector(`input[aria-label="Choose ${path}"]`) as HTMLInputElement;
    expect(box("skills/pdf").name).toBe("item");
    expect(box("skills/pdf").value).toBe("skill:skills/pdf");
    expect(box("skills/pdf").disabled).toBe(false);
    expect(box("skills/raw").disabled).toBe(true);
    expect(form.textContent).toContain("Import…");
  });

  it("lets root tick what a permission note would let in", () => {
    const out = html({
      root: true,
      rows: [{ ...ROWS[1], noteWouldAdmit: true, selectable: true } as SourceRow],
    });
    expect(out).toContain("A permission note would let it in.");
    expect(out).not.toMatch(/aria-label="Choose skills\/raw"[^>]*disabled/);
  });

  it("says when it hasn't been read and why its last read failed, with Refresh", () => {
    const out = html({
      source: {
        ...SUMMARY,
        readAt: null,
        commit: null,
        counts: null,
        lastError: "hostNotListed",
        lastErrorAt: READ_AT,
      },
      rows: [],
    });
    expect(out).toContain("Couldn&#x27;t read this repository <time");
    expect(out).toContain("its host isn&#x27;t on the list imports may fetch from");
    // Refresh is in the page's header, not here.
    expect(out).not.toContain("Refresh</button>");
    expect(out).not.toContain("Filter the items");
  });

  it("keeps the last listing under a failed read", () => {
    const out = html({ source: { ...SUMMARY, lastError: "unreachable", lastErrorAt: READ_AT } });
    expect(out).toContain("the host couldn&#x27;t be reached");
    expect(out).toContain("Licence: MIT");
  });

  it("filters by type and state with their counts, and searches", () => {
    const page = document.createElement("div");
    page.innerHTML = html({ filters: { type: "skill", state: "cant", q: "pdf" } });
    const form = page.querySelector('form[aria-label="Filter the items"]') as HTMLFormElement;
    expect(form.getAttribute("action")).toBe("/sources/01SRC");
    const options = (id: string) =>
      [...form.querySelectorAll(`#${id} option`)].map((option) => option.textContent);
    expect(options("source-type")).toEqual(["All types", "agent (1)", "skill (3)"]);
    expect(options("source-state")).toEqual([
      "All states",
      "Can be imported (1)",
      "Can't be imported (2)",
      "Imported (1)",
      "Update available (1)",
    ]);
    expect((form.querySelector("#source-q") as HTMLInputElement).value).toBe("pdf");
  });

  it("says when nothing matches, and when the source holds nothing", () => {
    expect(html({ rows: [], filters: { type: null, state: "can", q: "" } })).toContain(
      "No item matches these filters.",
    );
    expect(html({ rows: [] })).toContain("Nothing here: no skills");
  });

  it("pages at 50 with the filters kept, and lists what's no longer in the repository last", () => {
    const middle = html({ page: 2, pages: 3, filters: { type: "skill", state: null, q: "a b" } });
    expect(middle).toContain("Page 2 of 3");
    expect(middle).toContain('href="/sources/01SRC?type=skill&amp;q=a+b"');
    expect(middle).toContain('href="/sources/01SRC?type=skill&amp;q=a+b&amp;page=3"');
    const gone = {
      submissionId: "01OLD",
      status: "draft",
      workspace: "global",
      scope: "team",
      name: "old",
      item: null,
      changed: false,
      sourcePath: "skills/old",
    };
    expect(html({ page: 2, pages: 3, gone: [gone] })).not.toContain("No longer in the repository");
    const last = html({ page: 3, pages: 3, gone: [gone] });
    expect(last).toContain("No longer in the repository");
    expect(last).toContain("skills/old");
    expect(last).toContain('href="/submissions/01OLD"');
  });

  it("links the repository as a bare icon, and says when it was read under Refresh", () => {
    const link = document.createElement("div");
    link.innerHTML = renderToStaticMarkup(<OpenRepository source={SUMMARY} />);
    const a = link.querySelector("a") as HTMLAnchorElement;
    expect(a.getAttribute("href")).toBe("https://github.com/acme/skills");
    expect(a.target).toBe("_blank");
    expect(a.rel).toBe("noopener noreferrer");
    expect(a.getAttribute("aria-label")).toBe("Open skills on its host (opens in a new tab)");
    expect(a.textContent).toBe("");
    // An icon, not a button: no box, as the sidebar's Documentation.
    expect(a.className).not.toContain("border");
    expect(a.querySelector("svg")).not.toBeNull();
    const header = document.createElement("div");
    header.innerHTML = renderToStaticMarkup(
      <RefreshButton id="01SRC" status={<ReadLine source={SUMMARY} />} />,
    );
    expect(header.querySelector("form > button")?.textContent).toContain("Refresh");
    const line = header.querySelector("form > p") as HTMLElement;
    expect(line.innerHTML).toContain("Read <time");
    expect(line.textContent).toContain("commit 3f2a9c1.");
    expect(
      renderToStaticMarkup(
        <ReadLine source={{ ...SUMMARY, readAt: null, commit: null, counts: null }} />,
      ),
    ).toContain("Not read yet: Refresh reads it.");
  });

  it("says why a refresh couldn't be tried", () => {
    const out = renderToStaticMarkup(
      <RefreshButton id="01SRC" initial={{ error: "Too many looks at repositories." }} />,
    );
    expect(out).toContain("Too many looks at repositories.");
    expect(renderToStaticMarkup(<RefreshButton id="01SRC" initial={{ done: true }} />)).toContain(
      "Read again.",
    );
  });

  it("reads in Portuguese and French with no English left", async () => {
    for (const locale of ["pt", "fr"] as const) {
      const out = inLocale(locale, () =>
        [
          html({ gone: [] }),
          renderToStaticMarkup(<OpenRepository source={SUMMARY} />),
          renderToStaticMarkup(<ReadLine source={SUMMARY} />),
          renderToStaticMarkup(<SourcesTable sources={[SUMMARY]} root={false} />),
          renderToStaticMarkup(<SourcesTable sources={[]} root={true} />),
        ].join(""),
      );
      expect(await englishLeaks(["author"], locale, out), locale).toEqual([]);
    }
  });
});
