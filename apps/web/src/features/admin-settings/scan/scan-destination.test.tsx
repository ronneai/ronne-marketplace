// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scanSetup } from "@/server/domains/scans/services/scan-setup";
import type {
  SkillScanAnalysis,
  SkillScanSettings,
  StoredScanSetup,
} from "@/server/domains/settings/models/skill-scan-policy";

vi.mock("../actions", () => ({ saveSkillScanPolicy: vi.fn(), testScanConnection: vi.fn() }));
const { SkillScanForm } = await import("./SkillScanForm");
const { scanDestination } = await import("./SemanticConfirm");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NONE: StoredScanSetup = {
  provider: null,
  model: null,
  endpoint: null,
  timeout: null,
  command: null,
  keyEnc: null,
  url: null,
  urlGated: null,
  semanticUrl: null,
  semanticUrlGated: null,
};
const LIST = JSON.stringify([["/opt/a/skillspector-sandbox"]]);
const AUTH_SECRET = "test-secret-test-secret-test-secret-00";

/** The page's props as the server builds them, from the operator's config and root's settings. */
const settingsFor = (
  stored: Partial<StoredScanSetup> = {},
  analysis: SkillScanAnalysis = "static",
  env: Record<string, string> = {},
): SkillScanSettings => {
  const setup = scanSetup({ commands: LIST, env }, { ...NONE, ...stored }, AUTH_SECRET);
  return {
    policy: { enabled: true, types: ["skill"], analysis },
    blockScore: null,
    scanner: {
      configured: true,
      provider: setup.provider
        ? { name: setup.provider.name, model: setup.provider.model, host: setup.provider.host }
        : null,
      setup: setup.shown,
    },
    lastVersion: null,
    lastError: null,
    runsStatic: false,
  };
};

let unmount = async () => {};
afterEach(() => unmount());

/** Renders the tab and gives what root does in it, and what the analysis then says. */
const open = async (settings: SkillScanSettings) => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<SkillScanForm settings={settings} />));
  unmount = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
  // React listens for the events a person's input fires; the value goes through the native setter.
  const set = async (selector: string, value: string, event: "change" | "input") => {
    const field = host.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
    if (!field) throw new Error(`no field ${selector}`);
    const proto = Object.getPrototypeOf(field);
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, value);
      field.dispatchEvent(new Event(event, { bubbles: true }));
    });
  };
  return {
    /** New props, as after a save or another action's refresh of the page. */
    refresh: (next: SkillScanSettings) =>
      act(async () => root.render(<SkillScanForm settings={next} />)),
    endpoint: () => host.querySelector<HTMLInputElement>("#scan-endpoint")?.value ?? null,
    pick: (provider: string) => set("#scan-provider", provider, "change"),
    type: (id: "scan-model" | "scan-endpoint", value: string) => set(`#${id}`, value, "input"),
    choose: async (analysis: SkillScanAnalysis) => {
      const radio = host.querySelector<HTMLInputElement>(`input[value="${analysis}"]`);
      await act(async () => radio?.click());
    },
    semantic: () =>
      host.querySelector('input[value="semantic"]')?.closest("label")?.textContent ?? "",
    semanticOff: () => host.querySelector<HTMLInputElement>('input[value="semantic"]')?.disabled,
    warning: () => host.textContent?.match(/From now on.*?Save to confirm\./s)?.[0] ?? null,
  };
};

describe("the semantic choice follows the provider picked in the form (#293)", () => {
  it("says where the files go once root picks a provider, before any Save", async () => {
    const tab = await open(settingsFor());
    expect(tab.semanticOff()).toBe(true);
    expect(tab.semantic()).toContain("sent to the LLM provider, off this server");
    await tab.pick("anthropic");
    expect(tab.semanticOff()).toBe(false);
    expect(tab.semantic()).toContain("sent to anthropic at api.anthropic.com.");
    expect(tab.warning()).toBeNull();
    await tab.choose("semantic");
    expect(tab.warning()).toBe(
      "From now on, each scanned submission's files are sent to anthropic at api.anthropic.com. Save to confirm.",
    );
    await tab.type("scan-model", "claude-x");
    expect(tab.semantic()).toContain("sent to anthropic at api.anthropic.com (claude-x).");
  });

  it("follows the endpoint as it's typed, and says so when there's none yet", async () => {
    const tab = await open(settingsFor());
    await tab.pick("openai_compatible");
    await tab.choose("semantic");
    expect(tab.semantic()).toContain("sent to openai_compatible, at the endpoint entered above.");
    expect(tab.warning()).toContain("openai_compatible, at the endpoint entered above.");
    await tab.type("scan-endpoint", "https://llm.example.com/v1");
    expect(tab.semantic()).toContain("sent to openai_compatible at llm.example.com.");
    expect(tab.warning()).toContain("openai_compatible at llm.example.com.");
    await tab.type("scan-endpoint", "not a url");
    expect(tab.semantic()).toContain("at the endpoint entered above.");
  });

  it("uses the provider's own host until an endpoint is typed, where it needs none", async () => {
    const tab = await open(settingsFor());
    await tab.pick("openai");
    expect(tab.semantic()).toContain("sent to openai at api.openai.com.");
    await tab.type("scan-endpoint", "https://proxy.example.com:8443/v1");
    expect(tab.semantic()).toContain("sent to openai at proxy.example.com:8443.");
  });

  it("warns when semantic is saved and root picks another provider or host, not another model", async () => {
    const saved = settingsFor({ provider: "openai", model: "m1" }, "semantic");
    const tab = await open(saved);
    expect(tab.semantic()).toContain("sent to openai at api.openai.com (m1).");
    expect(tab.warning()).toBeNull();
    await tab.type("scan-model", "m2");
    expect(tab.warning()).toBeNull();
    await tab.type("scan-endpoint", "https://llm.example.com/v1");
    expect(tab.warning()).toContain("sent to openai at llm.example.com.");
    await tab.type("scan-endpoint", "");
    expect(tab.warning()).toBeNull();
    await tab.pick("anthropic");
    expect(tab.warning()).toContain("sent to anthropic at api.anthropic.com.");
    await tab.pick("");
    expect(tab.warning()).toBeNull();
    expect(tab.semantic()).toContain("off this server");
  });
});

describe("the semantic choice after the page refreshes (#293)", () => {
  it("names the host the fields hold after a save that cleared the endpoint", async () => {
    const proxy = { provider: "openai", model: "m1", endpoint: "https://proxy.example.com/v1" };
    const tab = await open(settingsFor(proxy, "semantic"));
    expect(tab.semantic()).toContain("sent to openai at proxy.example.com (m1).");
    await tab.pick("");
    await tab.refresh(settingsFor({}, "semantic"));
    await tab.pick("openai");
    expect(tab.endpoint()).toBe("");
    expect(tab.semantic()).toContain("sent to openai at api.openai.com.");
    expect(tab.warning()).toContain("sent to openai at api.openai.com.");
  });

  it("names the host the fields hold after a save to a provider without an endpoint", async () => {
    const tab = await open(
      settingsFor({ provider: "openai", endpoint: "https://proxy.example.com/v1" }, "semantic"),
    );
    await tab.pick("anthropic");
    await tab.refresh(settingsFor({ provider: "anthropic" }, "semantic"));
    await tab.pick("openai");
    expect(tab.semantic()).toContain("sent to openai at api.openai.com.");
  });

  it("follows an endpoint someone else saved meanwhile", async () => {
    const at = (host: string) =>
      settingsFor({ provider: "openai_compatible", endpoint: `https://${host}/v1` }, "semantic");
    const tab = await open(at("one.example.com"));
    await tab.refresh(at("two.example.com"));
    expect(tab.endpoint()).toBe("https://two.example.com/v1");
    expect(tab.semantic()).toContain("sent to openai_compatible at two.example.com.");
    expect(tab.warning()).toBeNull();
  });
});

describe("where the files go, without a browser (#293)", () => {
  const shown = settingsFor().scanner.setup;
  const draft = (provider: string, endpoint = "", model = "") => ({ provider, model, endpoint });

  it("reads the provider, the model and the host from what's typed", () => {
    expect(scanDestination(shown, null, draft(""))).toBeNull();
    expect(scanDestination(shown, null, draft("nobody"))).toBeNull();
    expect(scanDestination(shown, null, draft("ollama"))).toEqual({
      name: "ollama",
      model: null,
      host: null,
    });
    expect(scanDestination(shown, null, draft("ollama", " http://10.0.0.5:11434 ", " q "))).toEqual(
      { name: "ollama", model: "q", host: "10.0.0.5:11434" },
    );
    // A provider that takes no endpoint ignores one left in the field.
    expect(scanDestination(shown, null, draft("anthropic", "https://elsewhere.example"))).toEqual({
      name: "anthropic",
      model: null,
      host: "api.anthropic.com",
    });
  });

  it("gives the environment's provider as the server reads it, whatever is typed", () => {
    const env = {
      RONNE_SKILL_SCANNER_ENV_SKILLSPECTOR_PROVIDER: "anthropic",
      RONNE_SKILL_SCANNER_ENV_ANTHROPIC_API_KEY: "k",
    };
    const settings = settingsFor({}, "static", env);
    expect(settings.scanner.setup?.providerFrom).toBe("environment");
    expect(
      scanDestination(settings.scanner.setup, settings.scanner.provider, draft("openai")),
    ).toEqual({ name: "anthropic", model: null, host: "api.anthropic.com" });
    expect(scanDestination(undefined, null, draft("openai"))).toBeNull();
  });
});
