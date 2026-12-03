import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CatalogueEntry } from "@/server/domains/items/actions/catalogue";
import type { ContentSnippet } from "@/server/domains/search/models/search";
import { inLocale } from "@/test/intl";

vi.mock("@/features/favorites/actions", () => ({ toggleFavoriteFromForm: vi.fn() }));
const { ItemCard } = await import("./ItemCard");

const entry: CatalogueEntry = {
  id: "ITEM1",
  workspace: "global",
  privateWorkspace: false,
  personalWorkspace: false,
  scope: "team",
  name: "base",
  type: "skill",
  version: "1.2.3",
  description: "The base.",
  keywords: [],
  publishedAt: new Date("2026-09-20T10:00:00Z"),
  lastPublishedAt: new Date("2026-09-20T10:00:00Z"),
  risky: false,
  deprecatedMessage: null,
  installable: true,
  downloadCount: 7,
  support: { "claude-code": "native", codex: "native", cursor: "native" },
};

const snippet: ContentSnippet = {
  path: "SKILL.md",
  text: "…Runs kubectl rollout, then <b>kubectl</b> again…",
  marks: [
    [6, 13],
    [31, 38],
  ],
};

/** The card's snippet line, as rendered. */
const line = (html: string) => {
  const start = html.indexOf('data-testid="snippet"');
  return html.slice(html.lastIndexOf("<p", start), html.indexOf("</p>", start) + 4);
};

describe("an item card's snippet (144)", () => {
  it("shows the file's path and marks the matched words, in the list's full card, up to three lines", () => {
    const full = line(renderToStaticMarkup(<ItemCard entry={entry} snippet={snippet} />));
    expect(full).toContain("line-clamp-3");
    expect(full).toMatch(/In <span class="type-version text-fg">SKILL\.md<\/span>:/);
    expect(full.match(/<mark[^>]*>kubectl<\/mark>/g)).toHaveLength(2);
    // The file's text stays text: its markup is escaped, never rendered.
    expect(full).toContain("&lt;b&gt;");
    expect(full).not.toContain("<b>");
  });

  it("is one line in the grid's compact card", () => {
    const compact = line(
      renderToStaticMarkup(<ItemCard entry={entry} snippet={snippet} heading="h3" compact />),
    );
    expect(compact).toContain("line-clamp-1");
    expect(compact).toContain("SKILL.md");
    expect(compact.match(/<mark/g)).toHaveLength(2);
  });

  it("shows nothing without a snippet", () => {
    expect(renderToStaticMarkup(<ItemCard entry={entry} />)).not.toContain('data-testid="snippet"');
  });

  it("ignores a mark out of order or out of the text", () => {
    const odd = line(
      renderToStaticMarkup(
        <ItemCard
          entry={entry}
          snippet={{
            path: "a",
            text: "abc def",
            marks: [
              [4, 7],
              [0, 3],
              [5, 99],
            ],
          }}
        />,
      ),
    );
    expect(odd.match(/<mark[^>]*>([^<]*)<\/mark>/g)).toEqual([expect.stringContaining(">def<")]);
    expect(odd).toContain("abc ");
  });

  it("says where in Portuguese and French", async () => {
    for (const [locale, words] of [
      ["pt", "Em"],
      ["fr", "Dans"],
    ] as const) {
      const html = await inLocale(locale, () =>
        renderToStaticMarkup(<ItemCard entry={entry} snippet={snippet} />),
      );
      expect(line(html)).toContain(`${words} <span`);
    }
  });
});
