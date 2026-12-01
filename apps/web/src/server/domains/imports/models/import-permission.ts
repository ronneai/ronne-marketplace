/**
 * Root's permission note for an item without a licence on the instance's list (154, decision 3):
 * who gave the permission, how, its text, and optionally proof, a link or a stored file. The note
 * covers the commit imported; it's withdrawn by root when the author asks; and an item imported
 * with one isn't pushed to git repositories (153) until root allows it, as a separate choice.
 */
export type PermissionHow = "email" | "agreement" | "statement";

export const PERMISSION_HOW: readonly PermissionHow[] = ["email", "agreement", "statement"];

export type PermissionProof = { name: string; bytes: Uint8Array };

export type PermissionInput = {
  from?: unknown;
  how?: unknown;
  text?: unknown;
  url?: unknown;
  proof?: PermissionProof | null;
  /** "I have permission to copy and distribute this content in this instance." */
  confirmed?: unknown;
};

export type PermissionNote = {
  from: string;
  how: PermissionHow;
  text: string;
  url: string | null;
  proof: { bytes: Uint8Array; extension: ProofExtension } | null;
};

export type PermissionField = "from" | "how" | "text" | "url" | "proof" | "confirmed";

/** At most 5 MiB of proof: a PDF, an image or a text file (154). */
export const PROOF_MAX_BYTES = 5 * 1024 * 1024;
export const PERMISSION_TEXT_MAX = 5000;
const FROM_MAX = 200;
const URL_MAX = 2048;

type ProofExtension = "pdf" | "png" | "jpg" | "gif" | "webp" | "txt";

const startsWith = (bytes: Uint8Array, signature: readonly number[], at = 0): boolean =>
  signature.every((byte, i) => bytes[at + i] === byte);

/**
 * What the proof's bytes are, read from the bytes, never from its name: a PDF, a PNG, a JPEG, a
 * GIF, a WebP image, or UTF-8 text with no control characters. Null for anything else.
 */
export const proofType = (bytes: Uint8Array): ProofExtension | null => {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpg";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return "gif";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8))
    return "webp";
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    for (const character of text) {
      const code = character.codePointAt(0) ?? 0;
      if (code < 0x20 && character !== "\n" && character !== "\r" && character !== "\t")
        return null;
      if (code === 0x7f) return null;
    }
    return bytes.byteLength > 0 ? "txt" : null;
  } catch {
    return null;
  }
};

/**
 * Whether text holds a control character (C0, DEL, C1), or, for one line, any line break: the note's
 * fields are stored as typed, and PostgreSQL refuses a NUL.
 */
const hasControl = (value: string, multiline: boolean): boolean => {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    // A lone surrogate isn't text: stored, it would come back as U+FFFD without a word.
    if (code >= 0xd800 && code <= 0xdfff) return true;
    const allowedBreak =
      multiline && (character === "\n" || character === "\r" || character === "\t");
    if ((code < 0x20 && !allowedBreak) || (code >= 0x7f && code <= 0x9f)) return true;
    if (!multiline && (code === 0x2028 || code === 0x2029)) return true;
    // Marks that make a name read other than it is: bidi overrides and isolates, zero-width joins.
    if (!multiline && ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)))
      return true;
    if (!multiline && code >= 0x200b && code <= 0x200f) return true;
  }
  return false;
};

/** The note root typed, checked; the first field that can't be saved as typed is named. */
export const parsePermission = (
  input: PermissionInput,
): { ok: true; note: PermissionNote } | { ok: false; field: PermissionField } => {
  if (input.confirmed !== true && input.confirmed !== "on")
    return { ok: false, field: "confirmed" };
  const from = typeof input.from === "string" ? input.from.trim() : "";
  if (from === "" || from.length > FROM_MAX || hasControl(from, false))
    return { ok: false, field: "from" };
  const how = input.how;
  if (typeof how !== "string" || !PERMISSION_HOW.includes(how as PermissionHow))
    return { ok: false, field: "how" };
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (text === "" || text.length > PERMISSION_TEXT_MAX || hasControl(text, true))
    return { ok: false, field: "text" };
  const urlText = typeof input.url === "string" ? input.url.trim() : "";
  let url: string | null = null;
  if (urlText !== "") {
    let parsed: URL;
    try {
      parsed = new URL(urlText);
    } catch {
      return { ok: false, field: "url" };
    }
    // The address as stored, normalised: `é` and an IDN host grow when they're encoded.
    if (
      parsed.protocol !== "https:" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      hasControl(urlText, false) ||
      parsed.href.length > URL_MAX
    )
      return { ok: false, field: "url" };
    url = parsed.href;
  }
  let proof: PermissionNote["proof"] = null;
  if (input.proof) {
    const bytes = input.proof.bytes;
    const extension = bytes.byteLength <= PROOF_MAX_BYTES ? proofType(bytes) : null;
    if (!extension) return { ok: false, field: "proof" };
    proof = { bytes, extension };
  }
  return { ok: true, note: { from, how: how as PermissionHow, text, url, proof } };
};

/** What an imported draft's provenance holds about its permission, as the flags read it. */
export type ImportState = {
  /** A note applies to the import as it stands: recorded with it, not kept from an earlier one. */
  hasPermission: boolean;
  withdrawnAt: Date | null;
  pushAllowedAt: Date | null;
};

/**
 * The review page's and the item page's flags for an imported item (154): always *Imported*, and
 * *Unlicensed — permission recorded* (or *permission withdrawn*) when root recorded a note.
 */
export type ImportFlag = "imported" | "permission" | "permission_withdrawn";

export const importFlags = (state: ImportState): ImportFlag[] => [
  "imported",
  ...(state.hasPermission
    ? [state.withdrawnAt ? ("permission_withdrawn" as const) : ("permission" as const)]
    : []),
];

/**
 * Whether 153 may push the item to git repositories: yes for an item imported under a licence;
 * with a permission note, only once root allowed it, and never once the permission is withdrawn.
 */
export const importPushable = (state: ImportState): boolean =>
  !state.hasPermission || (state.pushAllowedAt !== null && state.withdrawnAt === null);
