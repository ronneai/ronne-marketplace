import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page, test } from "@playwright/test";
import { toastWith } from "./toast";
import { E2E_PASSWORD, E2E_SCOPE, E2E_SKILL, E2E_USERS } from "./users";

/**
 * Admin › Settings › Search (205, 206): root chooses OpenSearch at a fake one on this machine (the
 * harness allows 127.0.0.1 in RONNE_SEARCH_HTTP_HOSTS), confirms the copy, and Built-in answers
 * until the catalogue is copied; then the fake answers the catalogue's search, always asked about
 * the workspaces the reader sees, and Test connection says it's this instance's index. Built-in
 * again deletes the index when asked. The tests run one at a time, so no other test searches
 * meanwhile; Built-in is chosen again even when this one fails.
 */

type Doc = {
  id: string;
  name: string;
  description: string;
  keywords: string[];
  workspace: string;
  fingerprint: string;
};

/** Enough of OpenSearch's REST API for Ronne's connector (206): one index, in memory. */
const fakeOpenSearch = () => {
  let index: {
    name: string;
    alias: string | null;
    settings: unknown;
    mappings: unknown;
    docs: Map<string, Doc>;
  } | null = null;
  const searches: { workspaces: string[] }[] = [];
  let writes = 0;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const url = new URL(request.url ?? "/", "http://fake");
      const [, path, action, target] = url.pathname.split("/");
      // Writes come through the index's write alias, which only an existing index has.
      const name = index && path === index.alias ? index.name : path;
      const reply = (status: number, body: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(body));
      };
      const missing = () =>
        reply(404, { error: { type: "index_not_found_exception" }, status: 404 });
      if (path === "_alias") {
        if (index && index.alias === action)
          return reply(200, { [index.name]: { aliases: { [action]: {} } } });
        return reply(404, { error: "alias missing", status: 404 });
      }
      if (url.pathname === "/")
        return reply(200, { version: { distribution: "opensearch", number: "3.10.1" } });
      if (request.method === "PUT" && !action) {
        if (index) return reply(400, { error: { type: "resource_already_exists_exception" } });
        index = {
          name: name ?? "",
          alias: null,
          // Kept as created, as a real engine answers them.
          settings: JSON.parse(text).settings,
          mappings: JSON.parse(text).mappings,
          docs: new Map(),
        };
        return reply(200, { acknowledged: true });
      }
      if (!index || index.name !== name) return missing();
      if (request.method === "DELETE" && !action) {
        index = null;
        return reply(200, { acknowledged: true });
      }
      if (request.method === "GET" && action === "_alias")
        return reply(200, {
          [index.name]: { aliases: index.alias ? { [index.alias]: { is_write_index: true } } : {} },
        });
      if (request.method === "PUT" && action === "_alias") {
        index.alias = target ?? null;
        return reply(200, { acknowledged: true });
      }
      if (action === "_mapping") return reply(200, { [index.name]: { mappings: index.mappings } });
      if (action === "_settings") {
        const { index: own, ...rest } = index.settings as { index: object };
        return reply(200, { [index.name]: { settings: { index: { ...own, ...rest } } } });
      }
      if (action === "_count") return reply(200, { count: index.docs.size });
      if (action === "_stats")
        return reply(200, { _all: { primaries: { store: { size_in_bytes: 4096 } } } });
      if (action === "_bulk") {
        const lines = text
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line));
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (line.index) index.docs.set(line.index._id, lines[++i]);
          else if (line.delete) index.docs.delete(line.delete._id);
        }
        writes++;
        return reply(200, { errors: false, items: [] });
      }
      if (action === "_search") {
        const body = JSON.parse(text);
        const all = [...index.docs.values()].sort((a, b) => a.id.localeCompare(b.id));
        if (body.sort) {
          const after = body.search_after?.[0] ?? "";
          const page = all.filter((d) => d.id > after).slice(0, body.size);
          return reply(200, {
            hits: {
              hits: page.map((d) => ({
                _id: d.id,
                sort: [d.id],
                fields: { fingerprint: [d.fingerprint] },
              })),
            },
          });
        }
        const workspaces: string[] = body.query.bool.filter[0].terms.workspace;
        searches.push({ workspaces });
        const words: string[] = body.query.bool.must.map(
          (clause: { bool: { should: { match?: Record<string, { query: string }> }[] } }) =>
            Object.values(clause.bool.should[0]?.match ?? {})[0]?.query.toLowerCase() ?? "",
        );
        const hits = all.filter(
          (d) =>
            workspaces.includes(d.workspace) &&
            words.every((w) => `${d.name} ${d.description}`.toLowerCase().includes(w)),
        );
        return reply(200, {
          hits: {
            hits: hits.map((d) => ({
              _id: d.id,
              _score: 1,
              _source: { name: d.name },
              highlight: { name: [d.name] },
            })),
          },
        });
      }
      return reply(400, { error: { type: "unexpected" } });
    });
  });
  return {
    server,
    searches,
    writes: () => writes,
    documents: () => index?.docs.size ?? 0,
    exists: () => index !== null,
  };
};

const fake = fakeOpenSearch();
let server: Server;
let address = "";
test.beforeAll(async () => {
  server = fake.server;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const signIn = async (page: Page) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(E2E_USERS.searchRoot);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);
};

const backToBuiltin = async (page: Page, deleteIndex: boolean) => {
  await page.goto("/admin/settings?tab=search");
  const form = page.getByRole("form", { name: "Search engine" });
  await form.getByLabel("Engine").selectOption("builtin");
  if (deleteIndex) await form.getByText("Also delete the OpenSearch index").click();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(toastWith(page, "Search engine saved.")).toBeVisible();
};

test("root switches search to OpenSearch, it answers the catalogue, and back to Built-in", async ({
  page,
}) => {
  await signIn(page);
  let switchedBack = false;
  try {
    await page.goto("/admin/settings?tab=search");
    await expect(page.getByText("Searches are answered by: Built-in.")).toBeVisible();
    const form = page.getByRole("form", { name: "Search engine" });
    await form.getByLabel("Engine").selectOption("opensearch");
    await form.getByLabel("Address").fill(address);
    await form.getByRole("button", { name: "Save" }).click();
    // Asked first: where the catalogue goes.
    await expect(
      form.getByText(/Copy the catalogue to OpenSearch at 127\.0\.0\.1:\d+\?/),
    ).toBeVisible();
    await form.getByRole("button", { name: "Copy and switch" }).click();
    await expect(toastWith(page, "Search engine saved.")).toBeVisible();

    // The copy starts at the next search; Built-in answers until it's complete.
    const name = `@${E2E_SCOPE}/${E2E_SKILL}`;
    await expect(async () => {
      await page.goto(`/catalogue?q=${E2E_SKILL}`);
      await expect(page.getByRole("link", { name, exact: true })).toBeVisible({ timeout: 1_000 });
      await page.goto("/admin/settings?tab=search");
      await expect(page.getByText("Searches are answered by: OpenSearch.")).toBeVisible({
        timeout: 1_000,
      });
    }).toPass({ timeout: 60_000 });
    expect(fake.documents()).toBeGreaterThan(0);

    // Now OpenSearch answers, asked only about workspaces, and every hit checked again by Ronne.
    const before = fake.searches.length;
    await page.goto(`/catalogue?q=${E2E_SKILL}`);
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
    expect(fake.searches.length).toBeGreaterThan(before);
    expect(fake.searches.at(-1)?.workspaces.length).toBeGreaterThan(0);

    await page.goto("/admin/settings?tab=search");
    await page.getByRole("button", { name: "Test connection" }).click();
    await expect(page.getByText("OpenSearch 3.10.1 answered.").first()).toBeVisible();
    await expect(page.getByText("The index is this instance's.").first()).toBeVisible();

    await backToBuiltin(page, true);
    switchedBack = true;
    expect(fake.exists()).toBe(false);
    await page.reload();
    await expect(page.getByText("Searches are answered by: Built-in.")).toBeVisible();
    await page.goto(`/catalogue?q=${E2E_SKILL}`);
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  } finally {
    if (!switchedBack) await backToBuiltin(page, false).catch(() => {});
  }
});
