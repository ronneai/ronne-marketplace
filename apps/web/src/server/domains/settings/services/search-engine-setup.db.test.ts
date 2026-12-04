import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catalogueRevision } from "../../../db/catalogue-revision";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import type { Resolver } from "../../../net/endpoint";
import { listAuditEvents } from "../../audit/actions/audit";
import { endSessionsForNewSecret } from "../../identity/actions/instance-access";
import { createRoot } from "../../identity/actions/root-account";
import { ForbiddenError } from "../../identity/exceptions/errors";
import type { CurrentUser } from "../../identity/models/user";
import {
  InvalidSearchCredentialsError,
  InvalidSearchEngineError,
  InvalidSearchIndexError,
  InvalidSearchUrlError,
  SearchUrlCredentialsError,
  SearchUrlInternalError,
  SearchUrlNotHttpsError,
  SearchUrlUnresolvedError,
} from "../exceptions/errors";
import {
  defaultIndexName,
  openSearchCredentials,
  SEARCH_CREDENTIALS_ENC_KEY,
} from "../models/search-engine";
import { kyselySettingsRepository } from "../repositories/kysely-settings-repository";
import {
  checkSearchAddress,
  type SearchEngineConfig,
  type SearchEngineInput,
  searchEngineSettings,
  searchEngineSetup,
  setSearchEngine,
  storedSearchEngine,
} from "./search-engine-setup";
import type { SettingsDeps } from "./settings";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let root: CurrentUser;
let deps: SettingsDeps;
let instanceId: string;
const at = new Date("2026-12-04T12:00:00.000Z");
const AUTH_SECRET = "test-secret-test-secret-test-secret-00";
const PASSWORD = "pa55-SECRET-correct-horse";
const API_KEY = "ak-SECRET-0123456789abcdef";

const dns: Record<string, string[]> = {
  "search.example.com": ["93.184.215.14"],
  "search2.example.com": ["93.184.215.15"],
  "inside.example.com": ["10.0.0.9"],
  "mixed.example.com": ["93.184.215.16", "192.168.1.4"],
  "es.internal": ["10.1.2.3"],
};
const resolve: Resolver = async (host) => {
  const found = dns[host];
  if (!found) throw new Error("ENOTFOUND");
  return found;
};

beforeEach(async () => {
  t = await createTestDb();
  const { id } = await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password: "correct horse battery",
  });
  root = { id, email: "root@example.com", name: "Root", role: "root", workspaces: {} };
  deps = { repo: kyselySettingsRepository(t.db, t.dialect), now: () => at };
  instanceId = (await catalogueRevision(t.db)).instance;
});
afterEach(() => t.cleanup());

const BLANK: SearchEngineInput = {
  engine: "builtin",
  url: "",
  index: "",
  username: "",
  password: "",
  apiKey: "",
  removeCredentials: false,
};

const setupNow = async (config: SearchEngineConfig = {}, authSecret = AUTH_SECRET) =>
  searchEngineSetup({
    config,
    stored: await storedSearchEngine(deps.repo),
    authSecret,
    instanceId,
  });

/** Saves as root, with the setup as it is now under `config`. */
const save = async (
  value: Partial<SearchEngineInput>,
  config: SearchEngineConfig = {},
  user: CurrentUser | null = root,
) =>
  setSearchEngine(
    deps,
    { user, ip: "203.0.113.9" },
    { ...BLANK, ...value },
    { setup: await setupNow(config), authSecret: AUTH_SECRET, instanceId, resolve },
  );

const audits = async () =>
  (await listAuditEvents(t.db, t.dialect, {})).events.filter((e) => e.action === "settings.search");
const storedRows = async () =>
  JSON.stringify(await t.db.selectFrom("instance_settings").selectAll().execute());

describe("the search engine setup (205)", () => {
  it("is the built-in engine with this instance's index name until root chooses", async () => {
    const setup = await setupNow();
    expect(setup).toMatchObject({ engine: "builtin", url: null, credentials: null });
    expect(setup.indexName).toBe(defaultIndexName(instanceId));
    expect(setup.indexName).toMatch(/^ronne-[0-9a-z]{26}$/);
    expect(setup.shown).toMatchObject({
      engineFrom: "default",
      indexFrom: "default",
      credentials: "none",
      credentialsFrom: "default",
    });
  });

  it("saves an engine, its address as checked, an index and a password, audited without them", async () => {
    expect(
      await save({
        engine: "opensearch",
        url: "https://Search.Example.com:9200",
        index: "ronne-team",
        username: "ronne",
        password: PASSWORD,
      }),
    ).toEqual({ changed: true });
    const setup = await setupNow();
    expect(setup).toMatchObject({
      engine: "opensearch",
      url: "https://search.example.com:9200/",
      indexName: "ronne-team",
      credentials: { kind: "basic", username: "ronne", password: PASSWORD },
    });
    expect(setup.shown).toMatchObject({ engineFrom: "settings", credentials: "basic" });
    const [event] = await audits();
    expect(event?.metadata).toEqual({
      setup: {
        from: { engine: "builtin", host: null, index: null },
        to: { engine: "opensearch", host: "search.example.com:9200", index: "ronne-team" },
      },
      credentialsChange: "set",
    });
    expect(event?.ipAddress).toBe("203.0.113.9");
  });

  it("never puts the credentials in the page, the answer, the audit or the stored row", async () => {
    const answer = await save({
      engine: "elasticsearch",
      url: "https://search.example.com",
      apiKey: API_KEY,
    });
    const shown = searchEngineSettings({ user: root, ip: null }, await setupNow());
    await save({
      engine: "elasticsearch",
      url: "https://search.example.com",
      username: "ronne-user",
      password: PASSWORD,
    });
    const everything = JSON.stringify([
      answer,
      shown,
      searchEngineSettings({ user: root, ip: null }, await setupNow()),
      await audits(),
      await storedRows(),
    ]);
    for (const secret of [API_KEY, PASSWORD, "ronne-user"])
      expect(everything).not.toContain(secret);
    expect(shown.shown.credentials).toBe("apiKey");
    // The answer to a refused save names the problem, never what was typed.
    const refused = await save({
      engine: "solr",
      url: "https://search.example.com",
      apiKey: API_KEY,
    }).catch((error: Error) => error);
    expect(refused).toBeInstanceOf(InvalidSearchCredentialsError);
    expect(JSON.stringify([String(refused), (refused as Error).message])).not.toContain(API_KEY);
  });

  it("keeps the credentials when they're left empty, replaces and removes them, audited", async () => {
    const base = { engine: "opensearch", url: "https://search.example.com" };
    await save({ ...base, apiKey: API_KEY });
    expect(await save(base)).toEqual({ changed: false });
    expect((await setupNow()).credentials).toEqual({ kind: "apiKey", apiKey: API_KEY });
    await save({ ...base, username: "u", password: PASSWORD });
    expect((await setupNow()).credentials).toMatchObject({ kind: "basic" });
    await save({ ...base, removeCredentials: true });
    expect((await setupNow()).credentials).toBeNull();
    expect((await audits()).map((e) => e.metadata.credentialsChange)).toEqual([
      "removed",
      "replaced",
      "set",
    ]);
  });

  it("drops the credentials when the engine or the address's origin changes", async () => {
    await save({ engine: "opensearch", url: "https://search.example.com", apiKey: API_KEY });
    await save({ engine: "opensearch", url: "https://search2.example.com" });
    expect((await setupNow()).credentials).toBeNull();
    await save({ engine: "opensearch", url: "https://search.example.com", apiKey: API_KEY });
    await save({ engine: "elasticsearch", url: "https://search.example.com" });
    expect((await setupNow()).credentials).toBeNull();
    // A path on the same origin is the same cluster: kept.
    await save({ engine: "opensearch", url: "https://search.example.com", apiKey: API_KEY });
    await save({ engine: "opensearch", url: "https://search.example.com/proxy/" });
    expect((await setupNow()).credentials).toEqual({ kind: "apiKey", apiKey: API_KEY });
  });

  it("opens credentials only for the engine and origin they were typed for", async () => {
    await save({ engine: "opensearch", url: "https://search.example.com", apiKey: API_KEY });
    const sealed = (await storedSearchEngine(deps.repo)).credentialsEnc ?? "";
    expect(
      openSearchCredentials(AUTH_SECRET, sealed, {
        engine: "opensearch",
        url: "https://search2.example.com",
      }),
    ).toBeNull();
    expect(
      openSearchCredentials(AUTH_SECRET, sealed, {
        engine: "elasticsearch",
        url: "https://search.example.com",
      }),
    ).toBeNull();
    // Another AUTH_SECRET: shown as unreadable, never used.
    const other = await setupNow({}, "another-secret-another-secret-00000");
    expect(other.credentials).toBeNull();
    expect(other.shown.credentials).toBe("unreadable");
  });

  it("keeps the external address and credentials when root goes back to Built-in", async () => {
    await save({ engine: "opensearch", url: "https://search.example.com", apiKey: API_KEY });
    await save({ engine: "builtin" });
    const setup = await setupNow();
    expect(setup.engine).toBe("builtin");
    expect(setup.url).toBe("https://search.example.com/");
    await save({ engine: "opensearch", url: "https://search.example.com" });
    expect((await setupNow()).credentials).toEqual({ kind: "apiKey", apiKey: API_KEY });
    await expect(save({ engine: "builtin", apiKey: API_KEY })).rejects.toBeInstanceOf(
      InvalidSearchCredentialsError,
    );
  });

  it("refuses an unknown engine, a missing address, a bad index name and bad credentials", async () => {
    const url = "https://search.example.com";
    await expect(save({ engine: "meilisearch" })).rejects.toBeInstanceOf(InvalidSearchEngineError);
    await expect(save({ engine: "solr" })).rejects.toBeInstanceOf(InvalidSearchUrlError);
    for (const index of ["Ronne", "-ronne", "ronne team", "r".repeat(101), "ronne/x"])
      await expect(save({ engine: "solr", url, index }), index).rejects.toBeInstanceOf(
        InvalidSearchIndexError,
      );
    for (const bad of [
      { username: "u" },
      { password: PASSWORD },
      { username: "a:b", password: PASSWORD },
      { username: "u\n", password: "p\nq" },
      { username: "u", password: PASSWORD, apiKey: API_KEY },
      { apiKey: "x".repeat(4097) },
    ])
      await expect(
        save({ engine: "opensearch", url, ...bad }),
        JSON.stringify(Object.keys(bad)),
      ).rejects.toBeInstanceOf(InvalidSearchCredentialsError);
    expect(await audits()).toEqual([]);
  });

  it("is root's alone", async () => {
    const admin: CurrentUser = { ...root, id: "someone", role: "user", workspaces: {} };
    await expect(
      save({ engine: "solr", url: "https://search.example.com" }, {}, admin),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(save({ engine: "builtin" }, {}, null)).rejects.toBeInstanceOf(ForbiddenError);
    expect(() => searchEngineSettings({ user: admin, ip: null }, {} as never)).toThrow(
      ForbiddenError,
    );
  });
});

describe("the engine's address checks (205)", () => {
  const refusals: [string, new () => Error][] = [
    ["http://search.example.com", SearchUrlNotHttpsError],
    ["https://10.0.0.5:9200", SearchUrlInternalError],
    ["https://127.0.0.1", SearchUrlInternalError],
    ["https://[::1]", SearchUrlInternalError],
    ["https://169.254.169.254", SearchUrlInternalError],
    ["https://[fd00::1]", SearchUrlInternalError],
    ["https://[::ffff:10.0.0.1]", SearchUrlInternalError],
    ["https://localhost:9200", SearchUrlInternalError],
    ["https://inside.example.com", SearchUrlInternalError],
    ["https://mixed.example.com", SearchUrlInternalError],
    ["https://nowhere.example.com", SearchUrlUnresolvedError],
    ["https://ronne:pw@search.example.com", SearchUrlCredentialsError],
    ["https://search.example.com/?x=1", InvalidSearchUrlError],
    ["https://search.example.com/#x", InvalidSearchUrlError],
    // Empty: `new URL` reads no query or fragment, and keeps the `?` or `#` (witness, task 4).
    ["https://search.example.com/?", InvalidSearchUrlError],
    ["https://search.example.com/#", InvalidSearchUrlError],
    ["https://search.example.com/x?#", InvalidSearchUrlError],
    ["ftp://search.example.com", InvalidSearchUrlError],
    ["https://search.example.com\\@10.0.0.1/", InvalidSearchUrlError],
    [`https://search.example.com/${"a".repeat(2048)}`, InvalidSearchUrlError],
  ];

  it("refuses every kind on save, writing nothing", async () => {
    for (const [url, error] of refusals)
      await expect(save({ engine: "opensearch", url }), url).rejects.toBeInstanceOf(error);
    expect(await storedSearchEngine(deps.repo)).toEqual({
      engine: null,
      url: null,
      index: null,
      credentialsEnc: null,
    });
  });

  it("refuses every kind again before connecting, as DNS can change", async () => {
    for (const [url, error] of refusals)
      await expect(
        checkSearchAddress(url, { allowedHosts: new Set(), resolve }),
        url,
      ).rejects.toBeInstanceOf(error);
    // Saved while public, then the name points inside: refused before the connection.
    await save({ engine: "opensearch", url: "https://search.example.com" });
    dns["search.example.com"] = ["10.9.9.9"];
    try {
      const setup = await setupNow();
      await expect(
        checkSearchAddress(setup.url ?? "", { allowedHosts: setup.allowedHosts, resolve }),
      ).rejects.toBeInstanceOf(SearchUrlInternalError);
    } finally {
      dns["search.example.com"] = ["93.184.215.14"];
    }
    // Allowed: connects only to the addresses checked.
    await expect(
      checkSearchAddress("https://search.example.com", { allowedHosts: new Set(), resolve }),
    ).resolves.toMatchObject({ addresses: ["93.184.215.14"] });
  });

  it("lets the operator's hosts use http:// and private addresses", async () => {
    const config = { httpHosts: "es.internal, 10.0.0.5" };
    await save({ engine: "opensearch", url: "http://es.internal:9200" }, config);
    expect((await setupNow(config)).url).toBe("http://es.internal:9200/");
    await save({ engine: "opensearch", url: "http://10.0.0.5:9200" }, config);
    // Not in the list: still refused.
    await expect(
      save({ engine: "opensearch", url: "http://inside.example.com" }, config),
    ).rejects.toBeInstanceOf(SearchUrlNotHttpsError);
    // The list no longer has it: refused before connecting.
    const setup = await setupNow({});
    await expect(
      checkSearchAddress(setup.url ?? "", { allowedHosts: setup.allowedHosts, resolve }),
    ).rejects.toBeInstanceOf(SearchUrlNotHttpsError);
  });
});

describe("the environment's search settings (205)", () => {
  const env: SearchEngineConfig = {
    engine: "elasticsearch",
    url: "http://es.internal:9200",
    index: "ronne-ops",
    apiKey: API_KEY,
  };

  it("win over root's, part by part, and show read-only without the secret", async () => {
    await save({ engine: "opensearch", url: "https://search.example.com", index: "mine" });
    const setup = await setupNow(env);
    expect(setup).toMatchObject({
      engine: "elasticsearch",
      url: "http://es.internal:9200",
      indexName: "ronne-ops",
      credentials: { kind: "apiKey", apiKey: API_KEY },
    });
    expect(setup.shown).toMatchObject({
      engineFrom: "environment",
      urlFrom: "environment",
      indexFrom: "environment",
      credentials: "apiKey",
      credentialsFrom: "environment",
    });
    expect(JSON.stringify(searchEngineSettings({ user: root, ip: null }, setup))).not.toContain(
      API_KEY,
    );
    // The operator's address passes the checks, as one they list.
    await expect(
      checkSearchAddress(setup.url ?? "", { allowedHosts: setup.allowedHosts, resolve }),
    ).resolves.toMatchObject({ addresses: null });
    // Only the engine set there: root's address and index still count.
    expect(await setupNow({ engine: "solr" })).toMatchObject({
      engine: "solr",
      url: "https://search.example.com/",
      indexName: "mine",
    });
  });

  it("can't be changed by root's save: the fixed parts are kept", async () => {
    await save(
      {
        engine: "opensearch",
        url: "https://search.example.com",
        index: "mine",
        apiKey: "ak-typed",
      },
      env,
    );
    const stored = await storedSearchEngine(deps.repo);
    // Nothing the environment fixes was written, and no credentials were sealed.
    expect(stored).toEqual({ engine: null, url: null, index: null, credentialsEnc: null });
  });

  it("never shows a username or password written into RONNE_SEARCH_URL (witness, task 4)", async () => {
    const setup = await setupNow({
      engine: "opensearch",
      url: "https://admin:ENVPW@search.example.com:9200",
    });
    // Nothing of it is shown: an address with a username or password isn't one to show.
    expect(setup.shown.url).toBeNull();
    expect(JSON.stringify(searchEngineSettings({ user: root, ip: null }, setup))).not.toMatch(
      /ENVPW|admin/,
    );
    // And it's refused before connecting.
    await expect(
      checkSearchAddress(setup.url ?? "", { allowedHosts: setup.allowedHosts, resolve }),
    ).rejects.toBeInstanceOf(SearchUrlCredentialsError);
    // Not a URL: nothing of its text is shown.
    expect((await setupNow({ engine: "solr", url: "admin ENVPW search" })).shown.url).toBeNull();
    // With no scheme `admin:` parses as one; a query or a fragment may hold a key: none shown.
    for (const url of [
      "admin:ENVPW@search.example.com:9200",
      "opensearch:ENVPW@search.example.com",
      "https://search.example.com/?api_key=ENVPW",
      "https://search.example.com/#ENVPW",
      "https://search.example.com/?",
      "ftp://search.example.com/",
      // A password with `/` or `\` is parsed as the path, not as a password.
      "https://elastic:/ENVPW@search.example.com",
      "https://elastic:12345/ENVPW@search.example.com",
      "https://adm/ENVPW:x@search.example.com",
      "https://elastic:65535\\ENVPW@search.example.com",
      // Not credentials, but text no address needs: nothing shown either.
      "https://search.example.com/%3Fapi_key=ENVPW",
      "https://search.example.com/x;api_key=ENVPW",
      "https://search.example.com;api_key=ENVPW/",
    ])
      expect((await setupNow({ engine: "opensearch", url })).shown.url, url).toBeNull();
    // A plain address, a path and a port included, is shown as stored.
    for (const url of ["https://search.example.com:9200/solr/", "http://[::1]:8983/solr"])
      expect((await setupNow({ engine: "solr", url })).shown.url, url).toBe(new URL(url).href);
    for (const url of [] as string[])
      expect((await setupNow({ engine: "opensearch", url })).shown.url, url).toBeNull();
  });

  it("refuses an address that grows past the limit once normalised (witness, task 4)", async () => {
    // 1,027 characters typed, over 6,000 once percent-encoded: refused on save, nothing written.
    await expect(
      save({ engine: "opensearch", url: `https://search.example.com/${"é".repeat(1000)}` }),
    ).rejects.toBeInstanceOf(InvalidSearchUrlError);
    expect((await setupNow()).engine).toBe("builtin");
    // Just under it once encoded: saved, and passes again before connecting.
    await save({ engine: "opensearch", url: `https://search.example.com/${"é".repeat(330)}` });
    const setup = await setupNow();
    expect(
      (await checkSearchAddress(setup.url ?? "", { allowedHosts: setup.allowedHosts, resolve })).url
        .href,
    ).toBe(setup.url);
  });

  it("audits a change of path alone as the address's path, never the path", async () => {
    await save({ engine: "opensearch", url: "https://search.example.com/" });
    await save({ engine: "opensearch", url: "https://search.example.com/proxy/" });
    // Newest first.
    const [latest] = await audits();
    expect(latest?.metadata).toEqual({
      setup: {
        from: { engine: "opensearch", host: "search.example.com", index: null },
        to: { engine: "opensearch", host: "search.example.com", index: null },
        pathChanged: true,
      },
    });
  });

  it("names an engine it doesn't know, and the built-in engine answers", async () => {
    const setup = await setupNow({ engine: "vespa" });
    expect(setup.engine).toBe("builtin");
    expect(setup.shown).toMatchObject({
      engineFrom: "environment",
      invalidEnvironmentEngine: true,
    });
  });

  it("ignores an index name from the environment no engine accepts, and says so", async () => {
    for (const index of ["idx:ENVPW", "../_all", "a?b", "Ronne", "-x"]) {
      const setup = await setupNow({
        engine: "opensearch",
        url: "https://search.example.com",
        index,
      });
      expect(setup.indexName, index).toMatch(/^ronne-/);
      expect(setup.shown, index).toMatchObject({
        indexFrom: "default",
        invalidEnvironmentIndex: true,
      });
      expect(JSON.stringify(setup.shown), index).not.toContain(index);
    }
    const valid = await setupNow({ engine: "opensearch", index: "team-search" });
    expect(valid.shown).toMatchObject({
      indexName: "team-search",
      indexFrom: "environment",
      invalidEnvironmentIndex: false,
    });
  });
});

describe("the search credentials and the logs (205, witness of task 4)", () => {
  it("never writes them to the logs or the console: saved, opened, refused or rotated", async () => {
    const written: string[] = [];
    const keep = (chunk: unknown) => {
      written.push(String(chunk));
      return true;
    };
    const spies = [
      vi.spyOn(process.stdout, "write").mockImplementation(keep),
      vi.spyOn(process.stderr, "write").mockImplementation(keep),
      ...(["log", "info", "warn", "error", "debug"] as const).map((name) =>
        vi.spyOn(console, name).mockImplementation((...args) => {
          written.push(args.map(String).join(" "));
        }),
      ),
    ];
    try {
      await save({ engine: "opensearch", url: "https://search.example.com", apiKey: API_KEY });
      await save({
        engine: "opensearch",
        url: "https://search.example.com",
        username: "ronne-user",
        password: PASSWORD,
      });
      await save({ engine: "solr", url: "https://search.example.com", apiKey: API_KEY }).catch(
        () => {},
      );
      await setupNow();
      await endSessionsForNewSecret(t.db, t.dialect, () => {}, {
        from: AUTH_SECRET,
        to: "new-secret-new-secret-new-secret-0002",
      });
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    const all = written.join("\n");
    for (const secret of [API_KEY, PASSWORD, "ronne-user"]) expect(all).not.toContain(secret);
  });
});

describe("rotate-secret and the search credentials (205)", () => {
  it("re-seals them under the new AUTH_SECRET, so they still open", async () => {
    await save({ engine: "opensearch", url: "https://search.example.com", apiKey: API_KEY });
    const NEW_SECRET = "new-secret-new-secret-new-secret-0002";
    const counts = await endSessionsForNewSecret(t.db, t.dialect, () => {}, {
      from: AUTH_SECRET,
      to: NEW_SECRET,
    });
    expect(counts).toMatchObject({ settingSecrets: 1, settingUnreadable: 0 });
    const sealed = (await deps.repo.get(SEARCH_CREDENTIALS_ENC_KEY))?.value ?? "";
    const usedFor = { engine: "opensearch" as const, url: "https://search.example.com/" };
    expect(openSearchCredentials(NEW_SECRET, sealed, usedFor)).toEqual({
      kind: "apiKey",
      apiKey: API_KEY,
    });
    expect(openSearchCredentials(AUTH_SECRET, sealed, usedFor)).toBeNull();
  });
});
