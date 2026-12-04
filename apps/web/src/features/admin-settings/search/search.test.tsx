// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchEngineFailure } from "@/server/domains/search/models/external-search";
import type { SearchEngineStatus } from "@/server/domains/search/services/shared-search";
import {
  InvalidSearchIndexError,
  SearchUrlInternalError,
} from "@/server/domains/settings/exceptions/errors";
import type { SearchEngineShown } from "@/server/domains/settings/models/search-engine";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const search = vi.hoisted(() => ({
  dropSearchIndexFor: vi.fn(),
  forgetChosenEngine: vi.fn(),
  rebuildSearchIndexFor: vi.fn(),
  testSearchConnectionFor: vi.fn(),
  searchEngineStatusFor: vi.fn(),
}));
const settings = vi.hoisted(() => ({
  searchEngineSettings: vi.fn(),
  setSearchEngine: vi.fn(),
  checkTypedSearchAddress: vi.fn(),
}));
vi.mock("@/server/domains/search/actions/search", () => search);
vi.mock("@/server/domains/settings/actions/search-engine", () => settings);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/http/request-headers", () => ({ requestHeaders: async () => new Headers() }));

const { saveSearchEngine, testSearchEngine, rebuildSearchEngine } = await import("./actions");
const { inLocale } = await import("@/test/intl");
const { englishLeaks } = await import("@/test/english-leak");
const { SearchForm } = await import("./SearchForm");
const { SearchActions } = await import("./SearchActions");
const { SearchStatus } = await import("./SearchStatus");
const { copiesElsewhere } = await import("./confirm");

const SHOWN: SearchEngineShown = {
  engine: "builtin",
  engineFrom: "default",
  url: null,
  urlFrom: "default",
  indexName: "ronne-01abc",
  indexFrom: "default",
  credentials: "none",
  credentialsFrom: "default",
  invalidEnvironmentEngine: false,
  invalidEnvironmentIndex: false,
};
const SAVED: SearchEngineShown = {
  ...SHOWN,
  engine: "opensearch",
  engineFrom: "settings",
  url: "https://search.acme.example:9200/",
  urlFrom: "settings",
  credentials: "basic",
  credentialsFrom: "settings",
};
const NOW = Date.parse("2026-12-04T12:00:00.000Z");
const STATUS: SearchEngineStatus = {
  chosen: "builtin",
  answering: "builtin",
  building: false,
  progress: null,
  revision: 41,
  documents: 12,
  bytes: 2_150_000,
  updatedAt: "2026-12-04T11:00:00.000Z",
  lastError: null,
  fallbacks: 0,
  builtinFallback: true,
};
const html = (element: ReactElement) => renderToStaticMarkup(element);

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
const $ = <E extends Element = HTMLInputElement>(selector: string) =>
  host.querySelector(selector) as E | null;
const choose = async (selector: string, value: string) => {
  const select = $<HTMLSelectElement>(selector) as HTMLSelectElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setter?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
};
const button = (name: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === name) as
    | HTMLButtonElement
    | undefined;
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

describe("the Search tab's status (205)", () => {
  it("says what answers, the count, the revision and that nothing failed", () => {
    const page = html(<SearchStatus status={STATUS} now={NOW} />);
    expect(page).toContain("Searches are answered by: Built-in.");
    expect(page).toContain("12 items");
    expect(page).toContain("Text indexed");
    expect(page).toContain("2.1 MB");
    expect(page).toContain(">41<");
    expect(page).toContain('dateTime="2026-12-04T11:00:00.000Z"');
    expect(page).toContain(">None<");
    expect(page).not.toContain('role="alert"');
  });

  it("shows a build and its progress, and a build that failed, by kind and when", () => {
    const building = { ...STATUS, chosen: "opensearch" as const, building: true, progress: 1500 };
    const page = html(<SearchStatus status={building} now={NOW} />);
    expect(page).toContain("Building the OpenSearch index: the built-in engine answers meanwhile.");
    expect(page).toContain("1,500 items copied so far.");
    const failed = html(
      <SearchStatus
        status={{
          ...building,
          progress: null,
          lastError: { kind: "unauthorized", at: "2026-12-04T11:55:00.000Z" },
        }}
        now={NOW}
      />,
    );
    expect(failed).toContain("The index couldn&#x27;t be built");
    expect(failed).toContain("the engine refused the credentials");
    expect(failed).toContain('role="alert"');
    // A kind it doesn't know reads as a failure, never as the kind's text.
    expect(
      html(
        <SearchStatus
          status={{ ...building, lastError: { kind: "<b>x</b>", at: "2026-12-04T11:55:00.000Z" } }}
          now={NOW}
        />,
      ),
    ).toContain("the engine failed");
  });

  it("warns that searches fell back while the external engine answers, within the hour", () => {
    const answering: SearchEngineStatus = {
      ...STATUS,
      chosen: "elasticsearch",
      answering: "elasticsearch",
      lastError: { kind: "timeout", at: "2026-12-04T11:30:00.000Z" },
    };
    const page = html(<SearchStatus status={answering} now={NOW} />);
    expect(page).toContain("The external engine didn&#x27;t answer every search");
    expect(page).toContain("answered by the built-in engine");
    expect(
      html(<SearchStatus status={{ ...answering, builtinFallback: false }} now={NOW} />),
    ).toContain("RONNE_SEARCH_BUILTIN_FALLBACK is off");
    // Two hours later: the last error is listed, without the warning.
    const later = html(<SearchStatus status={answering} now={NOW + 2 * 60 * 60_000} />);
    expect(later).not.toContain("didn&#x27;t answer every search");
    expect(later).toContain("the engine took too long to answer");
  });
});

describe("the Search tab's setup form (205)", () => {
  it("asks for an address, an index and credentials only for an external engine", async () => {
    await mount(<SearchForm shown={SHOWN} />);
    expect($("#search-url")).toBeNull();
    await choose("#search-engine", "opensearch");
    expect($("#search-url")).not.toBeNull();
    expect($("#search-index")?.placeholder).toBe("ronne-01abc");
    expect($("#search-username")).not.toBeNull();
    expect($("#search-apiKey")).not.toBeNull();
    await choose("#search-engine", "solr");
    // Solr: a collection, and no API key.
    expect(host.textContent).toContain("Collection name");
    expect($("#search-apiKey")).toBeNull();
  });

  it("never shows a credential: only which kind is saved, and offers to remove them", async () => {
    await mount(<SearchForm shown={SAVED} />);
    expect(host.textContent).toContain("A username and password are saved.");
    expect($<HTMLInputElement>("#search-password")?.value).toBe("");
    expect($<HTMLInputElement>("#search-password")?.type).toBe("password");
    expect($('input[name="removeCredentials"]')).not.toBeNull();
    await mount(<SearchForm shown={{ ...SAVED, credentials: "unreadable" }} />);
    expect(host.textContent).toContain("Enter them again.");
  });

  it("shows what the environment sets as read-only, naming the variable", async () => {
    await mount(
      <SearchForm
        shown={{
          ...SAVED,
          engineFrom: "environment",
          urlFrom: "environment",
          indexFrom: "environment",
          indexName: "team-search",
          credentialsFrom: "environment",
        }}
      />,
    );
    expect($<HTMLSelectElement>("#search-engine")?.disabled).toBe(true);
    expect($("#search-url")?.disabled).toBe(true);
    expect($("#search-index")?.value).toBe("team-search");
    expect($("#search-username")).toBeNull();
    for (const variable of ["RONNE_SEARCH_ENGINE", "RONNE_SEARCH_URL", "RONNE_SEARCH_INDEX"])
      expect(host.textContent).toContain(`Set by ${variable} on the server`);
    await mount(
      <SearchForm
        shown={{ ...SHOWN, invalidEnvironmentEngine: true, invalidEnvironmentIndex: true }}
      />,
    );
    expect(host.textContent).toContain("RONNE_SEARCH_ENGINE names no engine Ronne knows");
    expect(host.textContent).toContain("RONNE_SEARCH_INDEX isn't a name every engine accepts");
  });

  it("asks before copying the catalogue elsewhere, and Cancel puts Save back", async () => {
    await mount(
      <SearchForm shown={SHOWN} initial={{ confirm: { engine: "opensearch", host: "x" } }} />,
    );
    // The initial answer isn't a fresh one: nothing to confirm yet.
    expect(button("Copy and switch")).toBeUndefined();
    const confirm = { confirm: { engine: "opensearch", host: "search.acme.example:9200" } };
    const page = html(<SearchForm shown={SHOWN} />);
    expect(page).toContain(">Save<");
    // As the server answers after Save: the question, with the engine and host.
    settings.searchEngineSettings.mockResolvedValue({ shown: SHOWN });
    const state = await saveSearchEngine(
      {},
      form({ engine: "opensearch", url: "https://search.acme.example:9200" }),
    );
    expect(state).toEqual(confirm);
    expect(settings.setSearchEngine).not.toHaveBeenCalled();
  });

  it("offers to delete the external index when switching back to Built-in", async () => {
    await mount(<SearchForm shown={SAVED} />);
    expect($('input[name="deleteIndex"]')).toBeNull();
    await choose("#search-engine", "builtin");
    expect($('input[name="deleteIndex"]')).not.toBeNull();
    expect(host.textContent).toContain("Also delete the OpenSearch index");
  });
});

describe("the Search tab's actions (205)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("saves once confirmed, and asks again for another address", async () => {
    settings.searchEngineSettings.mockResolvedValue({ shown: SAVED });
    settings.setSearchEngine.mockResolvedValue({ changed: true });
    // The same engine and address: no question.
    expect(
      await saveSearchEngine(
        {},
        form({ engine: "opensearch", url: "https://search.acme.example:9200" }),
      ),
    ).toEqual({ done: "saved" });
    expect(search.forgetChosenEngine).toHaveBeenCalled();
    // Another address: asked; confirmed: saved, with what was typed.
    expect(
      await saveSearchEngine({}, form({ engine: "opensearch", url: "https://other.acme.example" })),
    ).toEqual({ confirm: { engine: "opensearch", host: "other.acme.example" } });
    expect(
      await saveSearchEngine(
        {},
        form({
          engine: "opensearch",
          url: "https://other.acme.example",
          password: "s3cret",
          confirm: "yes",
        }),
      ),
    ).toEqual({ done: "saved" });
    expect(settings.setSearchEngine).toHaveBeenLastCalledWith(
      expect.any(Headers),
      expect.objectContaining({ url: "https://other.acme.example", password: "s3cret" }),
    );
  });

  it("refuses an address it would refuse before asking to copy there (witness, task 4)", async () => {
    settings.searchEngineSettings.mockResolvedValue({ shown: SHOWN });
    settings.checkTypedSearchAddress.mockRejectedValueOnce(new SearchUrlInternalError());
    const refused = await saveSearchEngine(
      {},
      form({ engine: "opensearch", url: "https://10.0.0.1" }),
    );
    expect(refused.confirm).toBeUndefined();
    expect(refused.field).toBe("url");
    expect(refused.error).toBeTruthy();
    expect(settings.checkTypedSearchAddress).toHaveBeenLastCalledWith(
      expect.any(Headers),
      "https://10.0.0.1",
    );
    expect(settings.setSearchEngine).not.toHaveBeenCalled();
  });

  it("names the field a refusal is about, in words", async () => {
    settings.searchEngineSettings.mockResolvedValue({ shown: SAVED });
    settings.setSearchEngine.mockRejectedValueOnce(new SearchUrlInternalError());
    const refused = await saveSearchEngine(
      {},
      form({ engine: "opensearch", url: "https://10.0.0.1", confirm: "yes" }),
    );
    expect(refused.field).toBe("url");
    expect(refused.error).toBeTruthy();
    settings.setSearchEngine.mockRejectedValueOnce(new InvalidSearchIndexError());
    expect(
      (await saveSearchEngine({}, form({ engine: "opensearch", url: SAVED.url ?? "", index: "A" })))
        .field,
    ).toBe("index");
  });

  it("deletes the external index before switching back, and saves nothing if that fails", async () => {
    settings.searchEngineSettings.mockResolvedValue({ shown: SAVED });
    settings.setSearchEngine.mockResolvedValue({ changed: true });
    search.dropSearchIndexFor.mockRejectedValueOnce(new SearchEngineFailure("unreachable"));
    expect(await saveSearchEngine({}, form({ engine: "builtin", deleteIndex: "on" }))).toEqual({
      error:
        "The external index couldn't be deleted (the engine couldn't be reached), so nothing was saved.",
    });
    expect(settings.setSearchEngine).not.toHaveBeenCalled();
    search.dropSearchIndexFor.mockResolvedValueOnce(undefined);
    expect(await saveSearchEngine({}, form({ engine: "builtin", deleteIndex: "on" }))).toEqual({
      done: "saved",
    });
    // Without the box: kept.
    await saveSearchEngine({}, form({ engine: "builtin" }));
    expect(search.dropSearchIndexFor).toHaveBeenCalledTimes(2);
  });

  it("shows Test connection's answer: version, support and whose index", async () => {
    search.testSearchConnectionFor.mockResolvedValue({
      ok: true,
      version: "2.19.0",
      supported: true,
      index: "ours",
    });
    const state = await testSearchEngine({}, new FormData());
    const page = html(<SearchActions engine="opensearch" answering initialTest={state} />);
    expect(page).toContain("OpenSearch 2.19.0 answered.");
    expect(page).toContain("The index is this instance&#x27;s.");
    expect(
      html(
        <SearchActions
          engine="opensearch"
          answering={false}
          initialTest={{
            result: { ok: true, version: "1.0.0", supported: false, index: "foreign" },
          }}
        />,
      ),
    ).toContain("Ronne doesn&#x27;t support this version");
    expect(
      html(
        <SearchActions
          engine="solr"
          answering={false}
          initialTest={{ result: { ok: false, kind: "no_connector" } }}
        />,
      ),
    ).toContain("Ronne has no connector for this engine yet");
  });

  it("offers Rebuild only once the external engine answers", async () => {
    expect(html(<SearchActions engine="opensearch" answering={false} />)).not.toContain(
      "Rebuild the index",
    );
    expect(html(<SearchActions engine="opensearch" answering />)).toContain("Rebuild the index");
    search.rebuildSearchIndexFor.mockResolvedValue(true);
    expect(await rebuildSearchEngine({}, new FormData())).toEqual({ done: "rebuilding" });
    search.rebuildSearchIndexFor.mockResolvedValue(false);
    expect(await rebuildSearchEngine({}, new FormData())).toEqual({ done: "nothing" });
  });

  it("knows when saving copies the catalogue elsewhere", () => {
    const saved = { engine: "opensearch", url: "https://search.acme.example/" };
    expect(
      copiesElsewhere(saved, { engine: "opensearch", url: "https://SEARCH.acme.example" }),
    ).toBe(false);
    expect(copiesElsewhere(saved, { engine: "elasticsearch", url: saved.url })).toBe(true);
    expect(copiesElsewhere(saved, { engine: "builtin", url: "" })).toBe(false);
    expect(copiesElsewhere({ engine: "builtin", url: null }, { engine: "solr", url: "" })).toBe(
      true,
    );
  });
});

describe("the Search tab in Portuguese and French (205)", () => {
  it("shows no English, whatever the state", async () => {
    for (const locale of ["pt", "fr"] as const) {
      const page = inLocale(locale, () =>
        html(
          <>
            <SearchStatus
              status={{
                ...STATUS,
                chosen: "opensearch",
                building: true,
                progress: 3,
                lastError: { kind: "unauthorized", at: "2026-12-04T11:55:00.000Z" },
              }}
              now={NOW}
            />
            <SearchStatus
              status={{
                ...STATUS,
                chosen: "solr",
                answering: "solr",
                builtinFallback: false,
                lastError: { kind: "timeout", at: "2026-12-04T11:55:00.000Z" },
              }}
              now={NOW}
            />
            <SearchForm
              shown={{ ...SAVED, credentials: "unreadable", invalidEnvironmentIndex: true }}
            />
            <SearchForm
              shown={{ ...SAVED, engineFrom: "environment", credentialsFrom: "environment" }}
            />
            <SearchActions
              engine="opensearch"
              answering
              initialTest={{
                result: { ok: true, version: "2.19.0", supported: false, index: "missing" },
              }}
            />
            <SearchActions
              engine="solr"
              answering={false}
              initialTest={{ result: { ok: false, kind: "builtin" } }}
            />
          </>,
        ),
      );
      expect(await englishLeaks(["admin", "common"], locale, page), locale).toEqual([]);
    }
  });
});
