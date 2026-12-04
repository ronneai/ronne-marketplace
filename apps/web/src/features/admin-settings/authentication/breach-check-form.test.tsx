// @vitest-environment happy-dom
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./breach-check-actions", () => ({ saveBreachCheck: vi.fn() }));
const { BreachCheckForm } = await import("./BreachCheckForm");
const { inLocale } = await import("@/test/intl");
const { englishLeaks } = await import("@/test/english-leak");

const html = (element: ReactElement) => renderToStaticMarkup(element).replaceAll("&#x27;", "'");
const checkbox = (page: string) =>
  /<input[^>]*id="breach-check-enabled"[^>]*>/.exec(page)?.[0] ?? "";

describe("the Breached passwords panel (196)", () => {
  it("is off until root turns it on, says what leaves the server, and never blocks", () => {
    const page = html(<BreachCheckForm policy={{ enabled: false, lastFailedAt: null }} />);
    expect(checkbox(page)).not.toContain("checked");
    expect(checkbox(page)).not.toContain("disabled");
    expect(page).toContain("Only the first 5 characters of the password's SHA-1 hash");
    expect(page).toContain("within 3 seconds");
    expect(page).not.toContain("Last check that failed");
  });

  it("shows the switch on, and when the service last didn't answer", () => {
    const page = html(
      <BreachCheckForm policy={{ enabled: true, lastFailedAt: "2026-12-04T12:00:00.000Z" }} />,
    );
    expect(checkbox(page)).toContain("checked");
    expect(page).toContain("Last check that failed");
    expect(page).toContain('dateTime="2026-12-04T12:00:00.000Z"');
  });

  it("leaks no English in Portuguese or French", async () => {
    for (const locale of ["pt", "fr"] as const) {
      const page = inLocale(locale, () =>
        html(
          <BreachCheckForm
            policy={{ enabled: true, lastFailedAt: "2026-12-04T12:00:00.000Z" }}
            initial={{ error: "x" }}
          />,
        ),
      );
      expect(await englishLeaks(["admin", "common"], locale, page), locale).toEqual([]);
    }
  });
});
