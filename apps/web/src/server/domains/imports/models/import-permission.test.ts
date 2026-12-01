import { describe, expect, it } from "vitest";
import {
  importFlags,
  importPushable,
  PROOF_MAX_BYTES,
  parsePermission,
  proofType,
} from "./import-permission";

const bytes = (...values: number[]) => new Uint8Array(values);
const text = (value: string) => new TextEncoder().encode(value);
const note = {
  from: "Jane Doe",
  how: "email",
  text: "You may use pdf in Acme's marketplace.",
  url: "https://acme.example/permission",
  confirmed: true,
};

describe("a permission note (154)", () => {
  it("reads who, how, the text, a link and the confirmation", () => {
    expect(parsePermission(note)).toEqual({
      ok: true,
      note: {
        from: "Jane Doe",
        how: "email",
        text: "You may use pdf in Acme's marketplace.",
        url: "https://acme.example/permission",
        proof: null,
      },
    });
  });

  it("refuses each field it can't save, the confirmation first", () => {
    for (const [input, field] of [
      [{ ...note, confirmed: false }, "confirmed"],
      [{ ...note, from: "" }, "from"],
      [{ ...note, from: "a\nb" }, "from"],
      [{ ...note, from: "x".repeat(201) }, "from"],
      [{ ...note, how: "rumour" }, "how"],
      [{ ...note, text: " " }, "text"],
      [{ ...note, text: "x".repeat(5001) }, "text"],
      [{ ...note, url: "http://acme.example" }, "url"],
      [{ ...note, url: "https://u:p@acme.example" }, "url"],
      [{ ...note, url: "javascript:alert(1)" }, "url"],
      [{ ...note, url: `https://a.com/${"é".repeat(2000)}` }, "url"],
      [{ ...note, from: "Jane\u0000Doe" }, "from"],
      [{ ...note, from: "Jane\u001bDoe" }, "from"],
      [{ ...note, from: "Jane\u2028Doe" }, "from"],
      [{ ...note, text: "Yes\u0000." }, "text"],
      [{ ...note, from: "Jane\u202eeoD" }, "from"],
      [{ ...note, from: "Ja\u200dne" }, "from"],
      [{ ...note, text: "Yes \ud800." }, "text"],
      [{ ...note, proof: { name: "a.exe", bytes: bytes(0x4d, 0x5a, 0x90, 0) } }, "proof"],
      [
        { ...note, proof: { name: "big.pdf", bytes: new Uint8Array(PROOF_MAX_BYTES + 1) } },
        "proof",
      ],
    ] as const)
      expect(parsePermission(input), field).toEqual({ ok: false, field });
  });

  it("keeps line breaks and tabs in the text", () => {
    const parsed = parsePermission({ ...note, text: "Dear Ronne,\n\tYes.\r\nJane" });
    expect(parsed.ok && parsed.note.text).toBe("Dear Ronne,\n\tYes.\r\nJane");
  });

  it("reads the proof's type from its bytes, never its name", () => {
    expect(proofType(text("%PDF-1.7\n"))).toBe("pdf");
    expect(proofType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("png");
    expect(proofType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("jpg");
    expect(proofType(text("GIF89a"))).toBe("gif");
    expect(proofType(text("RIFF\0\0\0\0WEBPVP8 "))).toBe("webp");
    expect(proofType(text("Yes, use it.\nJane"))).toBe("txt");
    expect(proofType(text("<html>\u0001</html>"))).toBeNull();
    expect(proofType(bytes(0xc3, 0x28))).toBeNull();
    expect(proofType(new Uint8Array())).toBeNull();
  });

  it("flags an import, its note and a withdrawal; pushes only once root allows it", () => {
    const plain = { hasPermission: false, withdrawnAt: null, pushAllowedAt: null };
    const noted = { ...plain, hasPermission: true };
    expect(importFlags(plain)).toEqual(["imported"]);
    expect(importFlags(noted)).toEqual(["imported", "permission"]);
    expect(importFlags({ ...noted, withdrawnAt: new Date() })).toEqual([
      "imported",
      "permission_withdrawn",
    ]);
    expect(importPushable(plain)).toBe(true);
    expect(importPushable(noted)).toBe(false);
    expect(importPushable({ ...noted, pushAllowedAt: new Date() })).toBe(true);
    expect(importPushable({ ...noted, pushAllowedAt: new Date(), withdrawnAt: new Date() })).toBe(
      false,
    );
  });
});
