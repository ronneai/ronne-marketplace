import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The form hands the confirmation what's saved, what's chosen, and where the files go now and
// as saved (135, #293).
vi.mock("./SemanticConfirm", async (original) => ({
  ...(await original<typeof import("./SemanticConfirm")>()),
  SemanticConfirm: (props: {
    saved: string;
    chosen: string;
    destination: { host: string | null } | null;
    savedDestination: { host: string | null } | null;
  }) =>
    `CONFIRM saved=${props.saved} chosen=${props.chosen} host=${props.destination?.host ?? "none"} savedHost=${props.savedDestination?.host ?? "none"}`,
}));
vi.mock("../actions", () => ({ saveSkillScanPolicy: vi.fn(), testScanConnection: vi.fn() }));

const { SkillScanForm } = await import("./SkillScanForm");

describe("the security scan form's confirmation (135)", () => {
  it("passes the saved and the chosen analysis, and where the files go", () => {
    const page = renderToStaticMarkup(
      <SkillScanForm
        settings={{
          policy: { enabled: true, types: ["skill"], analysis: "static" },
          blockScore: null,
          scanner: { configured: true, provider: { name: "ollama", model: null, host: "h:1" } },
          lastVersion: null,
          lastError: null,
          runsStatic: false,
        }}
      />,
    );
    expect(page).toContain("CONFIRM saved=static chosen=static host=h:1 savedHost=h:1");
  });
});
