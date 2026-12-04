import { describe, expect, it } from "vitest";
import { fingerprintOf, type SearchDocument } from "../models/search";
import { foldTerm, miniSearchIndex } from "./minisearch-index";

const doc = (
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

const indexOf = async (...documents: SearchDocument[]) => {
  const index = miniSearchIndex();
  await index.put(documents);
  return index;
};

const ids = async (
  index: ReturnType<typeof miniSearchIndex>,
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

describe("the MiniSearch index (142)", () => {
  it("ranks a name match, then an old name, then keywords, then the description", async () => {
    const index = await indexOf(
      doc("d", { name: "@team/other-d", description: "a deploy helper" }),
      doc("k", { name: "@team/other-k", keywords: ["deploy"] }),
      doc("n", { name: "@team/deploy" }),
    );
    expect(await ids(index, "deploy")).toEqual(["n", "k", "d"]);
    const hits = await index.search({ text: "deploy", workspaceIds: ["w1"], limit: 10 });
    expect(hits.map((hit) => hit.matches)).toEqual([["name"], ["keywords"], ["description"]]);
  });

  it("ranks a name match first even where the word is common in names and rare in keywords", async () => {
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

  it("finds an item by an old name", async () => {
    const index = await indexOf(
      doc("a", { name: "@team/new-name", aliases: ["@old/legacy-tool"] }),
    );
    expect(await ids(index, "legacy")).toEqual(["a"]);
    expect(
      (await index.search({ text: "legacy", workspaceIds: ["w1"], limit: 10 }))[0]?.matches,
    ).toEqual(["alias"]);
  });

  it("matches the last word by its start, the others as written", async () => {
    const index = await indexOf(doc("a", { name: "@team/deploy-tool" }));
    expect(await ids(index, "depl")).toEqual(["a"]);
    expect(await ids(index, "tool depl")).toEqual(["a"]);
    expect(await ids(index, "depl tool")).toEqual([]);
  });

  it("allows one typo from five letters, none below", async () => {
    const index = await indexOf(
      doc("a", { description: "deployment security" }),
      doc("b", { description: "lint" }),
    );
    expect(await ids(index, "deplyment")).toEqual(["a"]);
    expect(await ids(index, "secruity")).toEqual([]);
    expect(await ids(index, "lnt")).toEqual([]);
    expect(await ids(index, "dployent")).toEqual([]);
  });

  it("folds accents and case alike", async () => {
    const index = await indexOf(doc("a", { description: "Déploiement SÉCURISÉ" }));
    expect(await ids(index, "deploiement")).toEqual(["a"]);
    expect(await ids(index, "DÉPLOIEMENT securise")).toEqual(["a"]);
    expect(foldTerm("Ação")).toBe("acao");
  });

  it("has no word forms: a word finds longer words it starts, not shorter ones", async () => {
    const index = await indexOf(
      doc("short", { description: "deploy" }),
      doc("long", { description: "deploying" }),
    );
    expect((await ids(index, "deploy")).sort()).toEqual(["long", "short"]);
    expect(await ids(index, "deploying")).toEqual(["long"]);
  });

  it("needs every word", async () => {
    const index = await indexOf(
      doc("a", { description: "docker caddy" }),
      doc("b", { description: "docker" }),
    );
    expect(await ids(index, "docker caddy")).toEqual(["a"]);
  });

  it("finds only items in the workspaces and types asked for", async () => {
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

  it("answers nothing for a query with no words, and at most the limit", async () => {
    const index = await indexOf(
      doc("a", { description: "lint" }),
      doc("b", { description: "lint" }),
    );
    expect(await ids(index, "@ / -- !")).toEqual([]);
    expect(await ids(index, "")).toEqual([]);
    expect(await ids(index, "lint", { limit: 1 })).toHaveLength(1);
  });

  it("answers equal scores in name order", async () => {
    const index = await indexOf(
      doc("b", { name: "@team/b-lint" }),
      doc("a", { name: "@team/a-lint" }),
    );
    expect(await ids(index, "lint")).toEqual(["a", "b"]);
  });

  it("replaces a document put again, removes one, and keeps their fingerprints", async () => {
    const before = doc("a", { description: "old words" });
    const index = await indexOf(before, doc("b", { description: "other" }));
    const after = doc("a", { description: "new words" });
    await index.put([after]);
    expect(await ids(index, "old")).toEqual([]);
    expect(await ids(index, "new")).toEqual(["a"]);
    await index.remove(["b", "missing"]);
    expect(await ids(index, "other")).toEqual([]);
    expect(await index.fingerprints()).toEqual(new Map([["a", after.fingerprint]]));
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });
});

describe("fingerprintOf", () => {
  it("changes with any field or the listed version, not with the order of old names", () => {
    const base = { ...doc("a"), aliases: ["@x/1", "@x/2"] };
    const { fingerprint: _, ...fields } = base;
    const same = fingerprintOf({ ...fields, aliases: ["@x/2", "@x/1"] }, "v-a");
    expect(fingerprintOf(fields, "v-a")).toBe(same);
    expect(fingerprintOf(fields, "v-b")).not.toBe(same);
    expect(fingerprintOf({ ...fields, description: "x" }, "v-a")).not.toBe(same);
    expect(fingerprintOf({ ...fields, workspaceId: "w9" }, "v-a")).not.toBe(same);
  });
});

describe("file contents in the MiniSearch index (144)", () => {
  it("finds a word only in a file, below every other field, with the words matched there", async () => {
    const index = await indexOf(
      doc("in-file", { contents: "Runs kubectl rollout before the release." }),
      doc("in-description", { description: "a rollout helper" }),
      doc("in-name", { name: "@team/rollout" }),
    );
    expect(await ids(index, "rollout")).toEqual(["in-name", "in-description", "in-file"]);
    const hits = await index.search({ text: "rollout", workspaceIds: ["w1"], limit: 10 });
    expect(hits.at(-1)).toEqual({
      id: "in-file",
      matches: ["contents"],
      contentsTerms: ["rollout"],
    });
    // Only the words matched in a file: none for a name or description match.
    expect(hits[0]).toEqual({ id: "in-name", matches: ["name"] });
  });

  it("matches in a file as elsewhere: by the last word's start, with one typo, folded", async () => {
    const index = await indexOf(doc("a", { contents: "Le déploiement de Kubernetes" }));
    expect(await ids(index, "deploiement")).toEqual(["a"]);
    expect(await ids(index, "kuber")).toEqual(["a"]);
    expect(await ids(index, "kubernetis")).toEqual(["a"]);
    const [hit] = await index.search({ text: "kuber", workspaceIds: ["w1"], limit: 1 });
    expect(hit?.contentsTerms).toEqual(["kubernetes"]);
  });

  it("forgets a file's words when the document is put again without them", async () => {
    const index = await indexOf(doc("a", { contents: "helmfile" }));
    await index.put([doc("a", { contents: "kustomize" })]);
    expect(await ids(index, "helmfile")).toEqual([]);
    expect(await ids(index, "kustomize")).toEqual(["a"]);
  });
});

describe("fingerprintOf with contents (144)", () => {
  it("changes when the version's text arrives, and not without a contents key", () => {
    const fields = doc("a");
    expect(fingerprintOf(fields, "v-a", null)).toBe(fingerprintOf(fields, "v-a"));
    expect(fingerprintOf(fields, "v-a", "none")).not.toBe(fingerprintOf(fields, "v-a", "t1"));
    // Its text isn't hashed: only whether, and when, it was written.
    expect(fingerprintOf({ ...fields, contents: "x" }, "v-a", "t1")).toBe(
      fingerprintOf(fields, "v-a", "t1"),
    );
  });
});

describe("words after a tab (144, witness of task 5)", () => {
  it("splits a Makefile's or Go file's words on tabs", async () => {
    const index = await indexOf(
      doc("make", {
        contents: "test:\n\tgo test ./...\ndeploy:\n\tkubectl apply -f k8s\nvars\tregion\tzone",
      }),
    );
    for (const word of ["go", "kubectl", "region", "zone"]) {
      const [hit] = await index.search({ text: word, workspaceIds: ["w1"], limit: 1 });
      expect(hit?.contentsTerms).toEqual([word]);
    }
  });
});
