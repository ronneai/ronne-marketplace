import type { ItemType } from "@ronneai/core";

type Manifest = Readonly<Record<string, unknown>>;

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

/**
 * The file that holds what the item is (manifest spec §2): a skill's entry, an agent's prompt, a
 * rule's, command's or output style's body, a hook's or status line's script. Null for the types
 * whose settings are the whole item, and for a hook that runs an inline command. The item page
 * shows it first (044); search keeps it right after `ronne.yaml` (144).
 */
export const bodyPathOf = (manifest: Manifest, type: ItemType): string | null => {
  const block = record(manifest[type]);
  switch (type) {
    case "skill":
      return text(block.entry) ?? "SKILL.md";
    case "agent":
      return text(block.prompt);
    case "rule":
    case "command":
    case "output-style":
      return text(block.body);
    case "hook":
      return text(record(block.run).script);
    case "statusline":
      return text(block.script);
    default:
      return null;
  }
};
