import { describe, expect, it } from "vitest";
import {
  BUNDLED_DATA,
  LICENSE_FILE,
  MIT_TEXT,
  noticeEntries,
  noticeFileEntries,
  RULE,
  renderNotices,
  section,
} from "./notices.js";

describe("THIRD_PARTY_NOTICES (084)", () => {
  it("takes one entry per name@version from pnpm's licence list, with each version's folder", () => {
    const byLicense = {
      MIT: [
        { name: "zod", versions: ["4.6.5"], paths: ["/store/zod"] },
        { name: "@better-auth/utils", versions: ["0.4.2", "0.5.0"], paths: ["/a", "/b"] },
      ],
      "Apache-2.0": [{ name: "@swc/helpers", versions: ["0.5.23"], paths: ["/swc"] }],
      ISC: [{ name: "zod", versions: ["4.6.5"], paths: ["/store/zod"] }],
    };
    const read = (folder) => `text of ${folder}`;
    expect(noticeEntries(byLicense, read)).toEqual([
      { name: "@better-auth/utils", version: "0.4.2", license: "MIT", text: "text of /a" },
      { name: "@better-auth/utils", version: "0.5.0", license: "MIT", text: "text of /b" },
      { name: "@swc/helpers", version: "0.5.23", license: "Apache-2.0", text: "text of /swc" },
      { name: "zod", version: "4.6.5", license: "MIT", text: "text of /store/zod" },
    ]);
  });

  it("gives MIT's text when an MIT package ships no licence file, and says so for others", () => {
    expect(section({ name: "pgpass", version: "1.0.5", license: "MIT", text: "" })).toContain(
      MIT_TEXT,
    );
    expect(section({ name: "x", version: "1.0.0", license: "0BSD", text: "" })).toBe(
      "x 1.0.0 (0BSD)\n\n(No licence file in the package; its package.json says 0BSD.)",
    );
  });

  it("separates the packages, each under a name, version and licence heading", () => {
    const text = renderNotices("Title", [
      { name: "a", version: "1.0.0", license: "MIT", text: "A" },
      { name: "b", version: "2.0.0", license: "ISC", text: "B" },
    ]);
    expect(text).toBe(`Title\n\na 1.0.0 (MIT)\n\nA\n\n${RULE}\n\nb 2.0.0 (ISC)\n\nB\n`);
  });

  it("reads licence files, never source files", () => {
    for (const name of [
      "LICENSE",
      "LICENCE.md",
      "license.txt",
      "COPYING",
      "NOTICE",
      "LICENSE-MIT",
      "LICENSE-APACHE.txt",
    ])
      expect(LICENSE_FILE.test(name), name).toBe(true);
    for (const name of ["license.js", "LICENSE.ts", "licenses.json", "notice.d.ts"])
      expect(LICENSE_FILE.test(name), name).toBe(false);
  });

  it("credits the bundled throwaway email domains, with their source and licence (190)", () => {
    const [list] = BUNDLED_DATA;
    expect(list).toMatchObject({ name: "disposable-email-domains", license: "CC0-1.0" });
    const notices = renderNotices("Third-party software", BUNDLED_DATA);
    expect(notices).toContain("disposable-email-domains");
    expect(notices).toContain("CC0 1.0 Universal");
    expect(notices).toContain("github.com/disposable-email-domains/disposable-email-domains");
    // Every notices file the script writes ends with the bundled data.
    const entries = noticeFileEntries(
      { MIT: [{ name: "zod", versions: ["4.6.5"], paths: ["/z"] }] },
      [],
      () => "MIT text",
    );
    expect(entries.map((e) => e.name)).toEqual([
      "zod",
      "disposable-email-domains",
      "SecLists common passwords",
      "Google Sans (font)",
      "Google and LinkedIn sign-in marks",
    ]);
  });

  it("credits the bundled common passwords, with their source, commit file and MIT text (196)", () => {
    const list = BUNDLED_DATA.find((entry) => entry.name === "SecLists common passwords");
    expect(list).toMatchObject({ license: "MIT" });
    expect(list.version).toContain("common-passwords.source.json");
    const notices = renderNotices("Third-party software", [list]);
    expect(notices).toContain("github.com/danielmiessler/SecLists");
    expect(notices).toContain("xato-net-10-million-passwords-1000000.txt");
    expect(notices).toContain("Copyright (c) 2018 Daniel Miessler");
    expect(notices).toContain("Permission is hereby granted, free of charge");
  });

  it("names the sign-in buttons' font and the brands' marks, with their guidelines (192)", () => {
    const notices = renderNotices("Third-party software", BUNDLED_DATA);
    expect(notices).toContain("SIL Open Font License, Version 1.1");
    expect(notices).toContain("https://developers.google.com/identity/branding-guidelines");
    expect(notices).toContain("https://brand.linkedin.com/policies");
    expect(notices).toContain("aren't covered by\nRonne's MIT licence");
  });
});
