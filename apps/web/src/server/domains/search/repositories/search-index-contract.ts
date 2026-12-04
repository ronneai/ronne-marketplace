import { describe, expect, it } from "vitest";
import { fingerprintOf, type SearchDocument, type SearchIndex } from "../models/search";
import { snippetOf } from "../services/snippet";

/**
 * How every search engine must behave (205): the same tests run against each adapter (142's
 * MiniSearch, the fake, and 206's and 207's connectors), so a search answers alike whichever engine
 * is chosen. `create` gives an empty index for each test; an external adapter's `put` and `remove`
 * must be searchable when they return (refresh before answering). A difference an engine can't
 * avoid is listed in its spec and the Documentation, and skipped here by name in `skip`.
 */
export type ContractOptions = {
  create: () => SearchIndex | Promise<SearchIndex>;
  /** Tests this engine can't pass, by name, each with its reason in the connector's spec. */
  skip?: readonly string[];
};

export const doc = (
  id: string,
  fields: Partial<Omit<SearchDocument, "id" | "fingerprint">> = {},
): SearchDocument => {
  const document = {
    id,
    name: `@team/${id}`,
    aliases: [],
    type: "skill" as const,
    description: "",
    keywords: [],
    workspaceId: "w1",
    ...fields,
  };
  return { ...document, fingerprint: fingerprintOf(document, `v-${id}`) };
};

export const searchIndexContract = (engine: string, options: ContractOptions): void => {
  const test = (name: string, body: () => Promise<void>) =>
    options.skip?.includes(name) ? it.skip(name, body) : it(name, body);

  const indexOf = async (...documents: SearchDocument[]) => {
    const index = await options.create();
    if (documents.length > 0) await index.put(documents);
    return index;
  };
  const ids = async (
    index: SearchIndex,
    text: string,
    extra: { workspaceIds?: string[]; types?: SearchDocument["type"][]; limit?: number } = {},
  ) =>
    (
      await index.search({
        text,
        workspaceIds: extra.workspaceIds ?? ["w1"],
        types: extra.types,
        limit: extra.limit ?? 1000,
      })
    ).map((hit) => hit.id);
  const first = async (index: SearchIndex, text: string) =>
    (await index.search({ text, workspaceIds: ["w1"], limit: 1 }))[0];

  describe(`${engine} meets the search contract (205)`, () => {
    test("counts its items, and its size grows and shrinks with them, if it reports one", async () => {
      const index = await indexOf();
      const empty = await index.stats();
      expect(empty.documents).toBe(0);
      await index.put([doc("a", { description: "alpha" }), doc("b", { description: "beta" })]);
      const two = await index.stats();
      expect(two.documents).toBe(2);
      // Putting the same item again replaces it: still two.
      await index.put([doc("a", { description: "alpha again" })]);
      expect((await index.stats()).documents).toBe(2);
      await index.remove(["b"]);
      const one = await index.stats();
      expect(one.documents).toBe(1);
      for (const { bytes } of [empty, two, one])
        if (bytes !== null) expect(bytes).toBeGreaterThanOrEqual(0);
      // The text this process holds moves with each write; an engine's store size (206, 207)
      // changes only as it writes its segments, so it is only checked not to be negative.
      if (
        index.kind === "process" &&
        two.bytes !== null &&
        one.bytes !== null &&
        empty.bytes !== null
      ) {
        expect(two.bytes).toBeGreaterThan(empty.bytes);
        expect(one.bytes).toBeGreaterThan(0);
        expect(one.bytes).toBeLessThan(two.bytes + 100);
      }
    });

    test("ranks a name match, then an old name, then keywords, then the description, then files", async () => {
      const index = await indexOf(
        doc("f", { name: "@team/other-f", contents: "Runs deploy before the release." }),
        doc("d", { name: "@team/other-d", description: "a deploy helper" }),
        doc("k", { name: "@team/other-k", keywords: ["deploy"] }),
        // Its name sorts before the name match's: the old name still comes second.
        doc("a", { name: "@team/a-other", aliases: ["@old/deploy"] }),
        doc("n", { name: "@team/deploy" }),
      );
      const hits = await index.search({ text: "deploy", workspaceIds: ["w1"], limit: 10 });
      expect(hits.map((hit) => hit.id)).toEqual(["n", "a", "k", "d", "f"]);
      expect(hits.map((hit) => hit.matches)).toEqual([
        ["name"],
        ["alias"],
        ["keywords"],
        ["description"],
        ["contents"],
      ]);
    });

    test("ranks by the best field matched, however many fields the other words match", async () => {
      const index = await indexOf(
        doc("many", {
          name: "@team/a-many",
          keywords: ["deploy", "cluster"],
          description: "Deploy to a cluster.",
          contents: "deploy cluster",
        }),
        doc("named", { name: "@team/deploy", description: "For one cluster." }),
      );
      expect(await ids(index, "deploy cluster")).toEqual(["named", "many"]);
    });

    test("ranks a name match first even where the word is common in names and rare in keywords", async () => {
      const index = await indexOf(
        doc("deploy-a", { description: "The deploy-a item." }),
        doc("deploy-b", { description: "The deploy-b item." }),
        doc("deploy-c", { description: "The deploy-c item." }),
        doc("deploy-d", { description: "The deploy-d item." }),
        doc("lint", { keywords: ["deploy"] }),
        doc("notes", { description: "How we deploy." }),
      );
      const order = await ids(index, "deploy");
      expect(order.slice(0, 4).sort()).toEqual(["deploy-a", "deploy-b", "deploy-c", "deploy-d"]);
      expect(order.slice(4)).toEqual(["lint", "notes"]);
    });

    test("answers equal scores in name order", async () => {
      const index = await indexOf(
        doc("b", { name: "@team/b-lint" }),
        doc("a", { name: "@team/a-lint" }),
      );
      expect(await ids(index, "lint")).toEqual(["a", "b"]);
    });

    test("matches the last word by its start, the others as written", async () => {
      const index = await indexOf(doc("a", { name: "@team/deploy-tool" }));
      expect(await ids(index, "depl")).toEqual(["a"]);
      expect(await ids(index, "tool depl")).toEqual(["a"]);
      expect(await ids(index, "depl tool")).toEqual([]);
    });

    test("allows one typo from five letters, none below", async () => {
      const index = await indexOf(
        doc("a", { description: "deployment security" }),
        doc("b", { description: "lint" }),
      );
      expect(await ids(index, "deplyment")).toEqual(["a"]);
      expect(await ids(index, "secruity")).toEqual([]);
      expect(await ids(index, "lnt")).toEqual([]);
      // Four letters, one changed: still none.
      expect(await ids(index, "lont")).toEqual([]);
      expect(await ids(index, "dployent")).toEqual([]);
    });

    test("folds accents and case alike", async () => {
      const index = await indexOf(doc("a", { description: "Déploiement SÉCURISÉ" }));
      expect(await ids(index, "deploiement")).toEqual(["a"]);
      expect(await ids(index, "DÉPLOIEMENT securise")).toEqual(["a"]);
    });

    test("has no word forms: a word finds longer words it starts, not shorter ones", async () => {
      const index = await indexOf(
        doc("short", { description: "deploy" }),
        doc("long", { description: "deploying" }),
      );
      expect((await ids(index, "deploy")).sort()).toEqual(["long", "short"]);
      expect(await ids(index, "deploying")).toEqual(["long"]);
    });

    test("needs every word", async () => {
      const index = await indexOf(
        doc("a", { description: "docker caddy" }),
        doc("b", { description: "docker" }),
      );
      expect(await ids(index, "docker caddy")).toEqual(["a"]);
    });

    test("finds only items in the workspaces and types asked for", async () => {
      const index = await indexOf(
        doc("a", { description: "lint", workspaceId: "w1" }),
        doc("b", { description: "lint", workspaceId: "w2" }),
        doc("c", { description: "lint", workspaceId: "w1", type: "agent" }),
      );
      expect((await ids(index, "lint")).sort()).toEqual(["a", "c"]);
      expect((await ids(index, "lint", { workspaceIds: ["w1", "w2"] })).sort()).toEqual([
        "a",
        "b",
        "c",
      ]);
      expect(await ids(index, "lint", { workspaceIds: [] })).toEqual([]);
      expect(await ids(index, "lint", { types: ["agent"] })).toEqual(["c"]);
    });

    test("answers nothing for a query with no words, and at most the limit", async () => {
      const index = await indexOf(
        doc("a", { description: "lint" }),
        doc("b", { description: "lint" }),
      );
      expect(await ids(index, "@ / -- !")).toEqual([]);
      expect(await ids(index, "")).toEqual([]);
      expect(await ids(index, "lint", { limit: 1 })).toHaveLength(1);
    });

    test("answers more than a thousand hits when asked, so a capped search can tell (205)", async () => {
      const many = Array.from({ length: 1100 }, (_, i) =>
        doc(`m${String(i).padStart(4, "0")}`, { description: "deploy" }),
      );
      const index = await indexOf();
      for (let i = 0; i < many.length; i += 500) await index.put(many.slice(i, i + 500));
      expect(await ids(index, "deploy", { limit: 1001 })).toHaveLength(1001);
    });

    test("replaces a document put again, removes one, and keeps their fingerprints", async () => {
      const before = doc("a", { description: "old words" });
      const index = await indexOf(before, doc("b", { description: "other" }));
      const after = doc("a", { description: "new words" });
      await index.put([after]);
      expect(await ids(index, "old")).toEqual([]);
      expect(await ids(index, "new")).toEqual(["a"]);
      await index.remove(["b", "missing"]);
      expect(await ids(index, "other")).toEqual([]);
      expect(await index.fingerprints()).toEqual(new Map([["a", after.fingerprint]]));
    });

    test("says which words matched in files, and only for a match there", async () => {
      const index = await indexOf(
        doc("in-file", { contents: "Runs kubectl rollout before the release." }),
        doc("in-description", { description: "A rollout helper.", keywords: ["rollout"] }),
        doc("in-name", { name: "@team/rollout" }),
      );
      const hits = await index.search({ text: "rollout", workspaceIds: ["w1"], limit: 10 });
      expect(hits).toEqual([
        { id: "in-name", matches: ["name"] },
        { id: "in-description", matches: ["keywords", "description"] },
        { id: "in-file", matches: ["contents"], contentsTerms: ["rollout"] },
      ]);
    });

    test("matches in a file as elsewhere: by the last word's start, with one typo, folded", async () => {
      const index = await indexOf(doc("a", { contents: "Le déploiement de Kubernetes" }));
      expect(await ids(index, "deploiement")).toEqual(["a"]);
      expect(await ids(index, "kuber")).toEqual(["a"]);
      expect(await ids(index, "kubernetis")).toEqual(["a"]);
      expect((await first(index, "kuber"))?.contentsTerms).toEqual(["kubernetes"]);
    });

    test("splits a file's words on tabs and punctuation", async () => {
      const index = await indexOf(
        doc("make", {
          contents: "test:\n\tgo test ./...\ndeploy:\n\tkubectl apply -f k8s\nvars\tregion\tzone",
        }),
      );
      for (const word of ["go", "kubectl", "region", "zone", "k8s"])
        expect((await first(index, word))?.contentsTerms, word).toEqual([word]);
    });

    test("forgets a file's words when the document is put again without them", async () => {
      const index = await indexOf(doc("a", { contents: "helmfile" }));
      await index.put([doc("a", { contents: "kustomize" })]);
      expect(await ids(index, "helmfile")).toEqual([]);
      expect(await ids(index, "kustomize")).toEqual(["a"]);
    });

    test("gives the words a snippet marks", async () => {
      const text = "Before a release, run kubectl rollout status on the deployment.";
      const index = await indexOf(doc("a", { contents: text }));
      const hit = await first(index, "rollout stat");
      const snippet = snippetOf([{ path: "SKILL.md", text }], hit?.contentsTerms ?? []);
      expect(snippet?.path).toBe("SKILL.md");
      const marked = snippet?.marks.map(([start, end]) => snippet.text.slice(start, end));
      expect(marked).toEqual(["rollout", "status"]);
    });
  });
};
