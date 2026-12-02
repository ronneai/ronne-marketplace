// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImportPreview } from "@/server/domains/imports/services/imports";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("./actions", () => ({ lookAtSource: vi.fn(), importChosen: vi.fn() }));
vi.mock("../reviews/actions", () => ({ withdrawPermissionAction: vi.fn() }));
const { ImportFlow } = await import("./ImportFlow");
const { ImportedSummary } = await import("../reviews/ImportedSummary");
const { ImportedLine } = await import("../item-page/overview/ImportedLine");
const { ImportUnavailable } = await import("./ImportUnavailable");
const { inLocale } = await import("@/test/intl");
const { englishLeaks } = await import("@/test/english-leak");

const SCOPES = [{ name: "team", description: "A team.", personal: false }];
const PREVIEW: ImportPreview = {
  url: "https://github.com/acme/skills.git",
  ref: "refs/heads/main",
  commit: "3f2a9c1e0b6d4a7f8c9e1d2b3a4f5e6d7c8b9a0f",
  path: "",
  items: [
    {
      key: "skill:skills/pdf",
      type: "skill",
      format: "agent-skills",
      path: "skills/pdf",
      plugin: null,
      foundBy: "skills/",
      name: "pdf",
      needsDescription: false,
      licence: {
        importable: true,
        license: "MIT",
        files: [],
        setAside: [
          { path: "LICENSE", lines: ["Copyright (c) 2026 Jane Doe, Hobby Projects Alone"] },
        ],
      },
    },
    {
      key: "skill:skills/docx",
      type: "skill",
      format: "agent-skills",
      path: "skills/docx",
      plugin: null,
      foundBy: "skills/",
      name: "docx",
      needsDescription: false,
      licence: { importable: false, reason: "none" },
    },
    {
      key: "agent:agents/gpl.md",
      type: "agent",
      format: "claude-code",
      path: "agents/gpl.md",
      plugin: "review",
      foundBy: ".claude-plugin/marketplace.json › review",
      name: "gpl",
      needsDescription: false,
      licence: {
        importable: false,
        reason: "not-listed",
        license: "GPL-3.0-only",
        missing: ["GPL-3.0-only"],
        setAside: [],
      },
    },
  ],
  skipped: [{ path: "hooks", reason: "hooks" }],
  leftOut: [{ path: "vendor", reason: "submodule" }],
};

const LOOKED = {
  preview: PREVIEW,
  asked: { source: "acme/skills", repository: "", ref: "", path: "" },
};

let root: Root | null = null;
let host: HTMLElement;
const mount = async (element: ReactElement) => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root?.render(element));
};
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});
const $ = (selector: string) => host.querySelector(selector) as HTMLInputElement | null;
const submit = (label: string) =>
  act(async () =>
    (host.querySelector(`form[aria-label="${label}"]`) as HTMLFormElement).requestSubmit(),
  );
const click = (el: Element | null) => act(async () => (el as HTMLElement).click());
const flow = (props: Partial<Parameters<typeof ImportFlow>[0]> = {}) => (
  <ImportFlow scopes={SCOPES} repositories={[]} root={false} permissionNotes={true} {...props} />
);

describe("the import page (154)", () => {
  it("starts with where from: an address or owner/repo, a ref and a folder", async () => {
    await mount(flow());
    expect($("#import-source")).not.toBeNull();
    expect($("#import-ref")).not.toBeNull();
    expect($("#import-path")).not.toBeNull();
    expect($("#import-repository")).toBeNull();
    expect(host.textContent).not.toContain("What's there");
  });

  it("offers root's read repositories as a second way", async () => {
    await mount(flow({ repositories: [{ id: "r1", name: "private-skills" }] }));
    await click($('input[name="from"][value="repository"]'));
    expect(($("#import-repository") as unknown as HTMLSelectElement).value).toBe("r1");
    expect($("#import-source")).toBeNull();
  });

  it("shows an error the look answers with", async () => {
    await mount(
      flow({ initialLook: { error: "Imports can't fetch from evil.example: ask root." } }),
    );
    expect(host.textContent).toContain("Imports can't fetch from evil.example");
  });

  it("lists what's there: each licence, what its match set aside, and what isn't imported", async () => {
    await mount(flow({ initialLook: LOOKED }));
    const text = host.textContent ?? "";
    expect(text).toContain("At main, commit 3f2a9c1.");
    expect(text).toContain("Licence: MIT");
    expect(text).toContain("Copyright (c) 2026 Jane Doe, Hobby Projects Alone");
    expect(text).toContain("No licence found: its author hasn't allowed reuse.");
    expect(text).toContain("GPL-3.0-only isn't on this instance's list.");
    expect(text).toContain("2 things aren't imported");
    // Not root: an item without a licence on the list can't be chosen.
    expect($('input[aria-label="Import skills/pdf"]')?.disabled).toBe(false);
    expect($('input[aria-label="Import skills/docx"]')?.disabled).toBe(true);
    expect(text).toContain("ask root");
  });

  it("lets root choose an unlicensed item and asks for the permission note", async () => {
    await mount(flow({ root: true, initialLook: LOOKED }));
    await click($('input[aria-label="Import skills/docx"]'));
    expect(host.textContent).toContain("Permission note");
    expect($('input[name="proof:skill:skills/docx"]')).not.toBeNull();
    expect(host.textContent).toContain(
      "I have permission to copy and distribute this content in this instance.",
    );
  });

  it("doesn't offer a note while notes are off, even to root", async () => {
    await mount(flow({ root: true, permissionNotes: false, initialLook: LOOKED }));
    expect($('input[aria-label="Import skills/docx"]')?.disabled).toBe(true);
  });

  it("says so when the repository holds nothing to import", async () => {
    await mount(flow({ initialLook: { ...LOOKED, preview: { ...PREVIEW, items: [] } } }));
    expect(host.textContent).toContain("Nothing here can be imported");
  });

  it("opens from a source (201) at Into, with the items ticked and what was left out", async () => {
    await mount(
      flow({
        root: true,
        repositories: [
          { id: "r0", name: "archive" },
          { id: "r1", name: "skills" },
        ],
        initialLook: {
          preview: PREVIEW,
          asked: { source: "", repository: "r1", ref: "", path: "" },
        },
        initialChosen: ["skill:skills/pdf", "skill:skills/docx"],
        handoff: {
          name: "skills",
          left: [
            { key: "skill:skills/gone", reason: "missing" },
            { key: "agent:agents/x.md", reason: "refused" },
          ],
        },
      }),
    );
    const text = host.textContent ?? "";
    expect(($("#import-repository") as unknown as HTMLSelectElement).value).toBe("r1");
    expect(text).toContain("From skills: the items you ticked on its source page.");
    expect(text).toContain("2 items you ticked aren't here");
    expect(text).toContain("skill:skills/gone: not in the source's last listing.");
    expect(text).toContain("agent:agents/x.md: no licence this instance accepts.");
    expect($('input[aria-label="Import skills/pdf"]')?.checked).toBe(true);
    expect($('input[aria-label="Import agents/gpl.md"]')?.checked).toBe(false);
    // Root's permission note for the ticked item without a licence, and the Into step.
    expect(text).toContain("Permission note");
    expect($("#import-scope")).not.toBeNull();
    expect(text).toContain("Import 2");
  });

  it("drops a handoff's notices once the person looks at something else", async () => {
    await mount(
      flow({
        repositories: [{ id: "r1", name: "skills" }],
        initialLook: {
          preview: PREVIEW,
          asked: { source: "", repository: "r1", ref: "", path: "" },
        },
        initialChosen: ["skill:skills/pdf"],
        handoff: { name: "skills", left: [{ key: "skill:skills/gone", reason: "missing" }] },
      }),
    );
    expect(host.textContent).toContain("From skills");
    await submit("Where from");
    expect(host.textContent).not.toContain("From skills");
    expect(host.textContent).not.toContain("skill:skills/gone");
  });

  it("shows two left-out keys that read the same once cut short as two lines", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await mount(
      flow({
        handoff: {
          name: "skills",
          left: [
            { key: "skill:skills/xx…", reason: "tooLong" },
            { key: "skill:skills/xx…", reason: "tooLong" },
            { key: "skill:skills/pdf", reason: "tooMany" },
          ],
        },
      }),
    );
    expect(host.querySelectorAll("li.font-mono")).toHaveLength(3);
    expect(host.textContent).toContain("skill:skills/xx…: not an item of this source.");
    expect(host.textContent).toContain("skill:skills/pdf: more than 500 items at once.");
    expect(errors.mock.calls.flat().join(" ")).not.toContain("same key");
    errors.mockRestore();
  });

  it("says why nothing was handed over from a source that couldn't be read", async () => {
    await mount(
      flow({
        repositories: [{ id: "r1", name: "skills" }],
        handoff: { name: "skills", left: [{ key: "skill:skills/pdf", reason: "unread" }] },
      }),
    );
    const text = host.textContent ?? "";
    expect(text).toContain("1 item you ticked isn't here");
    expect(text).toContain(
      "skill:skills/pdf: skills hasn't been read yet, or its last read failed. Open it under External sources to see why.",
    );
    expect(text).not.toContain("From skills");
  });

  it("says why there's nothing to do: imports off, or not this person's to make", () => {
    expect(renderToStaticMarkup(<ImportUnavailable why="off" />)).toContain(
      "Imports are off on this instance",
    );
    expect(renderToStaticMarkup(<ImportUnavailable why="notAllowed" />)).toContain(
      "import on this instance: ask root who may import",
    );
  });

  it("sends what's chosen, into the scope, under the names typed", async () => {
    await mount(flow({ initialLook: LOOKED }));
    await click($('input[aria-label="Import skills/pdf"]'));
    const payload = host.querySelector('input[name="payload"]') as HTMLInputElement;
    expect(JSON.parse(payload.value)).toEqual({
      source: "acme/skills",
      repository: "",
      ref: "",
      path: "",
      commit: PREVIEW.commit,
      scope: "team",
      items: [{ key: "skill:skills/pdf", name: "pdf" }],
    });
  });

  it("asks for a description when the source gives none, and sends it", async () => {
    const undescribed = {
      ...PREVIEW,
      items: [{ ...PREVIEW.items[0], needsDescription: true } as (typeof PREVIEW.items)[number]],
    };
    await mount(flow({ initialLook: { ...LOOKED, preview: undescribed } }));
    expect($('textarea[id="import-description-skill:skills/pdf"]')).toBeNull();
    await click($('input[aria-label="Import skills/pdf"]'));
    const field = host.querySelector(
      'textarea[id="import-description-skill:skills/pdf"]',
    ) as HTMLTextAreaElement;
    expect(field.required).toBe(true);
    expect(host.textContent).toContain("The source doesn't describe it");
    const payload = () =>
      JSON.parse((host.querySelector('input[name="payload"]') as HTMLInputElement).value);
    expect(payload().items[0].description).toBe("");
  });

  it("links the drafts made or updated", async () => {
    await mount(
      flow({
        initialLook: LOOKED,
        initialTake: { imported: [{ name: "pdf", draftId: "01DRAFT", updated: false }] },
      }),
    );
    expect(host.querySelector('a[href="/submissions/01DRAFT"]')?.textContent).toBe("pdf");
    expect(host.textContent).toContain("1 draft ready");
  });

  it("reads in Portuguese and French with no English left", async () => {
    for (const locale of ["pt", "fr"] as const) {
      const html = inLocale(locale, () => renderToStaticMarkup(flow()));
      expect(await englishLeaks(["author"], locale, html), locale).toEqual([]);
    }
  });
});

describe("where an imported item came from (154)", () => {
  const imported = {
    sourceUrl: "https://github.com/acme/skills.git",
    sourcePath: "skills/pdf",
    commit: PREVIEW.commit,
    license: "MIT",
    setAside: ["Copyright (c) 2026 Jane Doe"],
    permission: null,
    hasProof: false,
    withdrawnAt: null,
  };

  it("shows the review page's provenance, flag and set-aside lines", () => {
    const html = renderToStaticMarkup(
      <ImportedSummary submissionId="s1" flags={["imported"]} imported={imported} />,
    );
    expect(html).toContain("Imported from github.com/acme/skills, skills/pdf at 3f2a9c1, MIT.");
    expect(html).toContain("Copyright (c) 2026 Jane Doe");
    expect(html).not.toContain("import-proof");
  });

  it("shows a permission note, and its proof only to who may read it", () => {
    const noted = {
      ...imported,
      license: "NOASSERTION",
      setAside: [],
      permission: { from: "Jane Doe", how: "email", text: "You may use it.", url: null },
      hasProof: true,
    };
    const as = (canReadProof: boolean) =>
      renderToStaticMarkup(
        <ImportedSummary
          submissionId="s1"
          flags={["imported", "permission"]}
          imported={{ ...noted, canReadProof }}
        />,
      );
    expect(as(true)).toContain("Unlicensed — permission recorded");
    expect(as(true)).toContain("Permission from Jane Doe, by email:");
    expect(as(true)).toContain('href="/submissions/s1/import-proof"');
    expect(as(false)).not.toContain("import-proof");
  });

  it("flags a withdrawn permission on the review page", () => {
    const html = renderToStaticMarkup(
      <ImportedSummary
        submissionId="s1"
        flags={["imported", "permission_withdrawn"]}
        imported={{ ...imported, withdrawnAt: new Date() }}
      />,
    );
    expect(html).toContain("Permission withdrawn");
  });

  it("offers root a way to withdraw the note, and says when the scan didn't look", () => {
    const html = renderToStaticMarkup(
      <ImportedSummary
        submissionId="s1"
        flags={["imported", "permission"]}
        imported={{
          ...imported,
          license: "NOASSERTION",
          permission: { from: "Jane Doe", how: "email", text: "You may use it.", url: null },
          canWithdraw: true,
          notScanned: "off",
        }}
      />,
    );
    expect(html).toContain("Not scanned: the security scan is off on this instance");
    expect(html).toContain("Withdraw permission");
    expect(html).toContain("The author asked to withdraw it");
    const plain = renderToStaticMarkup(
      <ImportedSummary submissionId="s1" flags={["imported"]} imported={imported} />,
    );
    expect(plain).not.toContain("Withdraw permission");
    expect(plain).not.toContain("Not scanned");
  });

  it("says when the scan is on but doesn't look at this type", () => {
    const html = renderToStaticMarkup(
      <ImportedSummary
        submissionId="s1"
        flags={["imported"]}
        imported={{ ...imported, notScanned: "type" }}
      />,
    );
    expect(html).toContain("the security scan doesn");
    expect(html).toContain("look at this item type here");
  });

  it("shows nothing for an item that wasn't imported", () => {
    expect(
      renderToStaticMarkup(<ImportedSummary submissionId="s" flags={[]} imported={null} />),
    ).toBe("");
    expect(renderToStaticMarkup(<ImportedLine imported={null} />)).toBe("");
  });

  it("shows the item page's line, its set-aside lines and the note, with a withdrawn permission", () => {
    const html = renderToStaticMarkup(
      <ImportedLine
        imported={{
          ...imported,
          license: "NOASSERTION",
          permission: "withdrawn",
          note: { from: "Jane Doe", how: "email", text: "You may use it." },
        }}
      />,
    );
    expect(html).toContain("Imported");
    expect(html).toContain("Permission withdrawn");
    expect(html).toContain("From github.com/acme/skills, skills/pdf at 3f2a9c1, NOASSERTION.");
    expect(html).toContain("Copyright (c) 2026 Jane Doe");
    expect(html).toContain("Permission from Jane Doe, by email:");
    expect(html).toContain("You may use it.");
  });
});
