import { describe, expect, it } from "vitest";
import { DEFAULT_IMPORT_LICENCES, LICENCES, licenceFor, stewardMarkup } from "./catalogue";
import {
  allowedBy,
  formatLicenceExpression,
  type LicenceExpression,
  parseLicenceExpression,
} from "./expression";
import {
  findLicence,
  type LicenceFile,
  licenceVerdict,
  matchLicenceText,
  readLicenceText,
} from "./find-licence";
import { STEWARD_TEXTS } from "./licence-texts";
import { compileTemplate, matchesTemplate } from "./template";
import { hasHiddenCharacters, words } from "./words";

// LICENSE files as repositories ship them (GitHub's choosealicense copies, filled in).
const MIT = `MIT License

Copyright (c) 2026 Jane Doe

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

const MIT_0 = `MIT No Attribution

Copyright 2026 Jane Doe

Permission is hereby granted, free of charge, to any person obtaining a copy of this
software and associated documentation files (the "Software"), to deal in the Software
without restriction, including without limitation the rights to use, copy, modify,
merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
`;

const ISC_WARRANTY = `THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
`;

const ISC = `ISC License

Copyright (c) 2026, Jane Doe

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

${ISC_WARRANTY}`;

const ZERO_BSD = `BSD Zero Clause License

Copyright (c) 2026 Jane Doe

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted.

${ISC_WARRANTY}`;

const BSD_CONDITIONS = `Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
`;

const BSD_WARRANTY = `THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
`;

const BSD_2 = `BSD 2-Clause License

Copyright (c) 2026, Jane Doe

${BSD_CONDITIONS}
${BSD_WARRANTY}`;

const BSD_3 = `BSD 3-Clause License

Copyright (c) 2026, Jane Doe

${BSD_CONDITIONS}
3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

${BSD_WARRANTY}`;

const ZLIB = `zlib License

(C) 2026 Jane Doe

This software is provided 'as-is', without any express or implied
warranty.  In no event will the authors be held liable for any damages
arising from the use of this software.

Permission is granted to anyone to use this software for any purpose,
including commercial applications, and to alter it and redistribute it
freely, subject to the following restrictions:

1. The origin of this software must not be misrepresented; you must not
   claim that you wrote the original software. If you use this software
   in a product, an acknowledgment in the product documentation would be
   appreciated but is not required.
2. Altered source versions must be plainly marked as such, and must not be
   misrepresented as being the original software.
3. This notice may not be removed or altered from any source distribution.
`;

const WRITTEN_FILES: Readonly<Record<string, string>> = {
  MIT,
  "MIT-0": MIT_0,
  ISC,
  "0BSD": ZERO_BSD,
  "BSD-2-Clause": BSD_2,
  "BSD-3-Clause": BSD_3,
  Zlib: ZLIB,
};

/** Each licence the catalogue knows, as a LICENSE file. */
/** A steward's text, which the module must hold. */
const steward = (id: string): string => {
  const text = STEWARD_TEXTS[id];
  if (text === undefined) throw new Error(`No steward text for ${id}`);
  return text;
};

const fileFor = (id: string): string => WRITTEN_FILES[id] ?? steward(id);

/** The same words laid out differently: one paragraph a line, spaces doubled, Windows line ends. */
const reflowed = (text: string): string =>
  text
    .split(/\n{2,}/)
    // A paragraph with a copyright line keeps its lines: a notice is a line of its own.
    .map((paragraph) =>
      paragraph.includes("Copyright")
        ? paragraph
        : paragraph
            .split("\n")
            .map((line) => line.trim())
            .join("  "),
    )
    .join("\r\n\r\n");

const file = (path: string, text: string): LicenceFile => ({ path, text });

describe("matching a licence file's text (154)", () => {
  it("knows every licence in the catalogue, and every default is one of them", () => {
    for (const id of DEFAULT_IMPORT_LICENCES) expect(licenceFor(id)?.id).toBe(id);
    for (const licence of LICENCES) expect(fileFor(licence.id), licence.id).toBeTruthy();
  });

  it("recognises each licence's own text", () => {
    for (const licence of LICENCES)
      expect(matchLicenceText(fileFor(licence.id)), licence.id).toBe(licence.id);
  });

  it("recognises a text with old Macs' line ends, and copyright lines with several holders", () => {
    expect(matchLicenceText(MIT.replaceAll("\n", "\r"))).toBe("MIT");
    expect(
      matchLicenceText(MIT.replace("Jane Doe", "Acme Inc. and contributors. All rights reserved.")),
    ).toBe("MIT");
    expect(matchLicenceText(MIT.replace("MIT License", "The MIT License (MIT)"))).toBe("MIT");
    for (const holder of [
      "José Müller-Lüdenscheidt <jose@example.com>",
      "2019, 2021–2026 The Acme Authors",
      "Acme, Inc.",
      "Jane O'Brien and others",
      "https://acme.example",
    ])
      expect(matchLicenceText(MIT.replace("Jane Doe", holder)), holder).toBe("MIT");
    expect(matchLicenceText(`\uFEFF${MIT}`)).toBe("MIT");
    expect(
      matchLicenceText(`SPDX-License-Identifier: GPL-3.0-or-later\n\n${steward("GPL-3.0-only")}`),
    ).toBe("GPL-3.0-only");
    expect(matchLicenceText(`SPDX-License-Identifier: MIT\n\n${BSD_2}`)).toBeNull();
  });

  it("recognises each with its whitespace and line ends changed", () => {
    for (const licence of LICENCES)
      expect(matchLicenceText(reflowed(fileFor(licence.id))), licence.id).toBe(licence.id);
  });

  it("recognises each under other copyright lines, a title and an SPDX identifier", () => {
    for (const licence of LICENCES) {
      const header = `# License\n\nSPDX-License-Identifier: ${licence.id}\n\nCopyright (c) 2019-2026 Acme Corp. and its contributors\nCopyright © 2025 Someone Else\nAll rights reserved.\n\n`;
      const text = fileFor(licence.id);
      // Its own copyright lines, when it opens with them (MIT's, BSD's), give way to the header's.
      const withoutOwn = text.replace(/^(?:[^\n]*License[^\n]*\n\s*)?(?:Copyright[^\n]*\n)+/, "");
      expect(matchLicenceText(header + withoutOwn), licence.id).toBe(licence.id);
    }
  });

  it("fills in the holders' names the licences leave open", () => {
    const named = BSD_3.replace(
      "Neither the name of the copyright holder nor the names of its",
      "Neither the name of Acme Corporation nor the names of its",
    ).replace("BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS", "BY ACME CORPORATION");
    expect(matchLicenceText(named)).toBe("BSD-3-Clause");
    expect(matchLicenceText(MIT.replace("THE\nAUTHORS OR COPYRIGHT HOLDERS", "JANE DOE"))).toBe(
      "MIT",
    );
  });

  it("takes Apache's appendix filled in, or left out", () => {
    const apache = steward("Apache-2.0");
    const appendix = apache.indexOf("APPENDIX:");
    expect(matchLicenceText(apache.slice(0, appendix))).toBe("Apache-2.0");
    expect(
      matchLicenceText(
        apache.replace("Copyright [yyyy] [name of copyright owner]", "Copyright 2026 Acme Corp."),
      ),
    ).toBe("Apache-2.0");
  });

  it("takes GNU's older copies, with the Foundation's postal address", () => {
    const old = steward("GPL-2.0-only")
      .replace("<https://fsf.org/>", "51 Franklin Street, Fifth Floor, Boston, MA 02110-1301 USA")
      .replace(
        "if not, see <https://www.gnu.org/licenses/>.",
        "if not, write to the Free Software Foundation, Inc.,\n    51 Franklin Street, Fifth Floor, Boston, MA 02110-1301 USA.",
      )
      .replaceAll("Moe Ghoul", "Ty Coon");
    expect(matchLicenceText(old)).toBe("GPL-2.0-only");
    expect(
      matchLicenceText(
        steward("GPL-3.0-only").replace(
          "www.gnu.org/licenses/why-not-lgpl",
          "www.gnu.org/philosophy/why-not-lgpl",
        ),
      ),
    ).toBe("GPL-3.0-only");
  });

  it("calls a modified text unknown, never the licence it was", () => {
    // A restriction added to the text, at its end, in its middle, or above it.
    expect(
      matchLicenceText(`${MIT}\nThe Software may not be used for commercial purposes.\n`),
    ).toBeNull();
    expect(
      matchLicenceText(
        MIT.replace(
          "subject to the following conditions:",
          "subject to the following conditions:\n\nNo commercial use.",
        ),
      ),
    ).toBeNull();
    expect(matchLicenceText(`Not for commercial use.\n\n${MIT}`)).toBeNull();
    expect(
      matchLicenceText(MIT.replace("Jane Doe", "Jane Doe. Not for commercial use.")),
    ).toBeNull();
    expect(matchLicenceText(`MIT License (personal use only)\n\n${MIT}`)).toBeNull();
    // On a title line, in words a licence's title uses elsewhere.
    expect(
      matchLicenceText(MIT.replace("MIT License", "MIT License - Noncommercial Only")),
    ).toBeNull();
    expect(matchLicenceText(MIT.replace("MIT License", "MIT License (NC, ND)"))).toBeNull();
    expect(
      matchLicenceText(
        `Creative Commons Attribution NonCommercial 4.0 International\n\n${steward("CC-BY-4.0")}`,
      ),
    ).toBeNull();
    // On a copyright line, as a second sentence or without a word that states terms.
    expect(
      matchLicenceText(MIT.replace("Jane Doe", "Jane Doe. Proprietary and confidential.")),
    ).toBeNull();
    expect(
      matchLicenceText(MIT.replace("Jane Doe", "Jane Doe, for Acme staff exclusively")),
    ).toBeNull();
    // Letters a person can't tell from Latin ones, or can't see at all.
    expect(
      matchLicenceText(MIT.replace("Jane Doe", "Jane Doe, f\u043er p\u0435rsonal us\u0435")),
    ).toBeNull();
    expect(
      matchLicenceText(MIT.replace("Jane Doe", "Jane Doe, for per\u200bsonal u\u200bse")),
    ).toBeNull();
    // Accents, and invisible marks that split a word.
    expect(
      matchLicenceText(
        MIT.replace("THE\nAUTHORS OR COPYRIGHT HOLDERS", "THE AUTHORS (FOR PÉRSONAL ÚSE)"),
      ),
    ).toBeNull();
    expect(
      matchLicenceText(
        MIT.replace(
          "THE\nAUTHORS OR COPYRIGHT HOLDERS",
          "THE AUTHORS (FOR PER\u034fSONAL U\u034fSE)",
        ),
      ),
    ).toBeNull();
    // A second sentence after the holder's name.
    for (const holder of ["Jane Doe. Free For Hobbyists.", "JANE DOE. FOR HOBBYISTS ALONE."])
      expect(matchLicenceText(MIT.replace("Jane Doe", holder)), holder).toBeNull();
    expect(
      matchLicenceText(
        steward("Apache-2.0").replace(
          "Copyright [yyyy] [name of copyright owner]",
          "Copyright 2026 Acme Corp. Free For Hobbyists.",
        ),
      ),
    ).toBeNull();
    // A copyright line that says more than a name, in words no list would hold.
    for (const holder of [
      "Acme Corp, for paying customers",
      "Jane Doe \u2014 NC",
      "Jane Doe; resale requires consent",
      "Jane Doe (see TERMS.md)",
    ])
      expect(matchLicenceText(MIT.replace("Jane Doe", holder)), holder).toBeNull();
    expect(
      matchLicenceText(
        MIT.replace(
          "THE\nAUTHORS OR COPYRIGHT HOLDERS",
          "THE AUTHORS, WHOSE CONSENT IS REQUIRED FOR RESALE,",
        ),
      ),
    ).toBeNull();
    expect(
      matchLicenceText(
        steward("Apache-2.0").replace(
          "Copyright [yyyy] [name of copyright owner]",
          "Copyright 2026 Acme Corp. Resale requires written consent.",
        ),
      ),
    ).toBeNull();
    // Where the licence leaves words open: a holder's name, a blank in an appendix.
    expect(
      matchLicenceText(
        MIT.replace(
          "THE\nAUTHORS OR COPYRIGHT HOLDERS",
          "THE AUTHORS (WHO FORBID ANY COMMERCIAL EXPLOITATION)",
        ),
      ),
    ).toBeNull();
    expect(
      matchLicenceText(
        steward("Apache-2.0").replace(
          "Copyright [yyyy] [name of copyright owner]",
          "Copyright 2026 Acme Corp. This software may not be used for commercial purposes.",
        ),
      ),
    ).toBeNull();
    expect(
      matchLicenceText(
        steward("GPL-3.0-only").replace(
          "<one line to give the program's name and a brief idea of what it does.>",
          "Foo. Not for military use.",
        ),
      ),
    ).toBeNull();
    // The Commons Clause after Apache's text.
    expect(
      matchLicenceText(
        `${steward("Apache-2.0")}\n"Commons Clause" License Condition v1.0\n\nThe Software is provided to you by the Licensor under the License, as defined below, subject to the following condition.\n`,
      ),
    ).toBeNull();
    // One word changed, deep in a long text.
    expect(
      matchLicenceText(steward("GPL-3.0-only").replace("irrevocable", "revocable")),
    ).toBeNull();
    // A clause taken out of the middle.
    expect(
      matchLicenceText(
        ZLIB.replace(
          "2. Altered source versions must be plainly marked as such, and must not be\n   misrepresented as being the original software.\n",
          "",
        ),
      ),
    ).toBeNull();
  });

  it("calls a text unknown when it's none of them, or empty, or too long to be one", () => {
    expect(matchLicenceText("All rights reserved. Do not copy.")).toBeNull();
    expect(matchLicenceText("")).toBeNull();
    expect(matchLicenceText("Copyright (c) 2026 Jane Doe\n")).toBeNull();
    expect(matchLicenceText(`${MIT}\n${"x ".repeat(150_000)}`)).toBeNull();
  });

  it("tells close licences apart", () => {
    expect(matchLicenceText(BSD_2)).toBe("BSD-2-Clause");
    expect(matchLicenceText(BSD_3)).toBe("BSD-3-Clause");
    expect(matchLicenceText(ISC)).toBe("ISC");
    expect(matchLicenceText(ZERO_BSD)).toBe("0BSD");
    expect(matchLicenceText(MIT_0)).toBe("MIT-0");
  });

  it("stays fast on a long text built to make a matcher go back and forth", () => {
    const started = performance.now();
    matchLicenceText(`Permission is hereby granted, ${"THE AUTHORS OR ".repeat(15_000)}`);
    matchLicenceText(`${"Redistribution and use in source and binary forms ".repeat(3_000)}`);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe("what a match sets aside, for a person to read (154)", () => {
  it("reports the lines above the text, filled-in notices and changed holder wording", () => {
    const hobby = MIT.replace("Jane Doe", "Jane Doe, Hobby Projects Alone").replace(
      "THE\nAUTHORS OR COPYRIGHT HOLDERS",
      "THE AUTHORS, FOR HOBBYISTS ALONE,",
    );
    expect(readLicenceText(hobby)).toEqual({
      id: "MIT",
      setAside: [
        "Copyright (c) 2026 Jane Doe, Hobby Projects Alone",
        "the authors for hobbyists alone",
      ],
    });
    const filled = steward("Apache-2.0").replace(
      "Copyright [yyyy] [name of copyright owner]",
      "Copyright 2026 Acme Corp.",
    );
    expect(readLicenceText(filled)?.setAside).toEqual(["Copyright 2026 Acme Corp."]);
  });

  it("reports nothing for the licence's own wording, a bullet or an unfilled blank", () => {
    expect(readLicenceText(BSD_3)?.setAside).toEqual(["Copyright (c) 2026, Jane Doe"]);
    for (const id of [
      "GPL-2.0-only",
      "GPL-3.0-only",
      "LGPL-2.1-only",
      "AGPL-3.0-only",
      "Apache-2.0",
    ])
      expect(readLicenceText(steward(id))?.setAside.join(" "), id).toMatch(
        /^Copyright \(C\) [0-9, ]+Free Software Foundation, Inc\.,?( <https:\/\/fsf\.org\/>)?$|^$/,
      );
  });

  it("takes only a number, a letter or a Roman numeral as a list's bullet", () => {
    expect(matchLicenceText(ZLIB.replace("1. The origin", "iv. The origin"))).toBe("Zlib");
    expect(
      matchLicenceText(ZLIB.replace("1. The origin", "Hobbyists Alone. The origin")),
    ).toBeNull();
  });
});

describe("characters a person can't see or tell apart (154)", () => {
  it("finds format characters, stray marks and other scripts, but not accents or a BOM", () => {
    expect(hasHiddenCharacters("Jane Doe, José Müller, Ærøskøbing")).toBe(false);
    expect(hasHiddenCharacters("Jose\u0301")).toBe(false);
    expect(hasHiddenCharacters("\uFEFFMIT License")).toBe(false);
    for (const text of [
      "per\u200bsonal",
      "per\u00adsonal",
      "per\u034fsonal",
      "use\ufe0f",
      "f\u043er",
      "\u2800",
    ])
      expect(hasHiddenCharacters(text), JSON.stringify(text)).toBe(true);
  });

  it("makes a licence file that holds one unknown, wherever it is", () => {
    expect(matchLicenceText(`${MIT}\u200b`)).toBeNull();
    expect(matchLicenceText(MIT.replace("Jane Doe", "Jane D\u043ee"))).toBeNull();
    expect(matchLicenceText(MIT.replace("Jane Doe", "Jane Doe. All rights reserved."))).toBe("MIT");
    expect(matchLicenceText(MIT.replace("Jane Doe", "J. R. Doe and Acme Co. contributors"))).toBe(
      "MIT",
    );
  });
});

describe("the template markup (154)", () => {
  it("reads open words, optional parts and choices", () => {
    const template = compileTemplate("A {{any:1-2}} B {{opt}}C D{{/opt}} {{one:E|F G}}");
    expect(matchesTemplate(template, words("a x b e"))).toBe(true);
    expect(matchesTemplate(template, words("a x y b c d f g"))).toBe(true);
    expect(matchesTemplate(template, words("a b e"))).toBe(false);
    expect(matchesTemplate(template, words("a x b c e"))).toBe(false);
    expect(matchesTemplate(template, words("a x b e e"))).toBe(false);
  });

  it("refuses broken markup", () => {
    expect(() => compileTemplate("A {{opt}} B")).toThrow("{{/opt}}");
    expect(() => compileTemplate("A {{/opt}}")).toThrow("{{opt}}");
    expect(() => compileTemplate("A {{any:5-2}}")).toThrow("word range");
    expect(() => compileTemplate("A {{what}}")).toThrow("unknown tag");
    expect(() => stewardMarkup("Apache-2.0", "no appendix here, nor anything")).toThrow("APPENDIX");
  });
});

describe("license: expressions (154)", () => {
  const parsed = (text: string) => {
    const expression = parseLicenceExpression(text);
    return expression ? formatLicenceExpression(expression) : null;
  };

  it("reads ids, AND, OR, WITH and brackets, writing ids as the catalogue does", () => {
    expect(parsed("mit")).toBe("MIT");
    expect(parsed("GPL-3.0+")).toBe("GPL-3.0+");
    expect(parsed("gpl-3.0-or-later")).toBe("GPL-3.0-or-later");
    expect(parsed("MIT OR Apache-2.0")).toBe("MIT OR Apache-2.0");
    expect(parsed("(MIT or apache-2.0) and CC-BY-4.0")).toBe("(MIT OR Apache-2.0) AND CC-BY-4.0");
    expect(parsed("GPL-2.0-only WITH Classpath-exception-2.0")).toBe(
      "GPL-2.0-only WITH Classpath-exception-2.0",
    );
    expect(parsed("LicenseRef-acme")).toBe("LicenseRef-acme");
  });

  it("reads prose, a file's name and broken expressions as no expression", () => {
    for (const text of [
      "Complete terms in LICENSE.txt",
      "Proprietary. LICENSE.txt has complete terms",
      "MIT AND",
      "(MIT",
      "MIT)",
      "OR MIT",
      "MIT WITH",
      "NONE++",
      "GPL-3.0+-only",
      "",
      "x".repeat(501),
    ])
      expect(parsed(text), text).toBeNull();
  });

  it("allows OR when either is listed, AND only when both are, and names what's missing", () => {
    const check = (text: string, listed: string[]) =>
      allowedBy(parseLicenceExpression(text) as LicenceExpression, listed);
    expect(check("MIT OR GPL-3.0-only", ["MIT"])).toEqual({ allowed: true, missing: [] });
    expect(check("MIT AND GPL-3.0-only", ["MIT"])).toEqual({
      allowed: false,
      missing: ["GPL-3.0-only"],
    });
    expect(check("GPL-3.0-or-later", ["GPL-3.0"])).toEqual({ allowed: true, missing: [] });
    expect(check("GPL-3.0+", ["GPL-3.0-only"])).toEqual({ allowed: true, missing: [] });
    // SPDX's "no licence" and "not stated", and exceptions, are never allowed, even if listed.
    for (const id of ["NONE", "NOASSERTION", "Linux-syscall-note", "LLVM-exception", "NONE+"])
      expect(check(id, [id]), id).toEqual({ allowed: false, missing: [id] });
    expect(check("MIT OR NONE", ["MIT", "NONE"])).toEqual({ allowed: true, missing: [] });
    expect(check("GPL-2.0-only WITH Classpath-exception-2.0", ["GPL-2.0-only"]).allowed).toBe(true);
    expect(check("LicenseRef-acme", [...DEFAULT_IMPORT_LICENCES])).toEqual({
      allowed: false,
      missing: ["LicenseRef-acme"],
    });
  });
});

describe("finding an item's licence (154)", () => {
  const listed = [...DEFAULT_IMPORT_LICENCES];
  const apache = steward("Apache-2.0");

  it("finds none when the item and its repository say nothing", () => {
    const finding = findLicence({
      statement: null,
      itemFiles: [file("SKILL.md", "# Skill")],
      repositoryFiles: [],
    });
    expect(licenceVerdict(finding, listed)).toEqual({ importable: false, reason: "none" });
  });

  it("takes the repository's licence file when the item has no say of its own", () => {
    const finding = findLicence({
      statement: null,
      itemFiles: [file("SKILL.md", "# Skill")],
      repositoryFiles: [file("LICENSE", MIT), file("README.md", "# Repo")],
    });
    expect(licenceVerdict(finding, listed)).toEqual({
      importable: true,
      license: "MIT",
      files: [file("LICENSE", MIT)],
      setAside: [{ path: "LICENSE", lines: ["Copyright (c) 2026 Jane Doe"] }],
    });
  });

  it("finds licence files under each name, in any case", () => {
    for (const name of ["LICENSE", "license.md", "License.txt", "COPYING"])
      expect(
        findLicence({ statement: null, itemFiles: [], repositoryFiles: [file(name, MIT)] })
          .expression,
        name,
      ).toEqual({ kind: "id", id: "MIT" });
  });

  it("lets an item's own licence win over its repository's", () => {
    const own = findLicence({
      statement: null,
      itemFiles: [file("LICENSE.txt", apache)],
      repositoryFiles: [file("LICENSE", steward("GPL-3.0-only"))],
    });
    expect(licenceVerdict(own, listed)).toMatchObject({ importable: true, license: "Apache-2.0" });
    const said = findLicence({
      statement: "MIT",
      itemFiles: [],
      repositoryFiles: [file("LICENSE", steward("GPL-3.0-only"))],
    });
    expect(licenceVerdict(said, listed)).toEqual({
      importable: true,
      license: "MIT",
      files: [],
      setAside: [],
    });
  });

  it("keeps the repository's file with the item when it's the licence the item names", () => {
    const finding = findLicence({
      statement: "MIT",
      itemFiles: [],
      repositoryFiles: [file("LICENSE", MIT)],
    });
    expect(finding.files).toEqual([file("LICENSE", MIT)]);
  });

  it("reads a license: that names a file as what that file says", () => {
    const finding = findLicence({
      statement: "Complete terms in LICENSE.txt",
      itemFiles: [file("LICENSE.txt", apache)],
      repositoryFiles: [],
    });
    expect(licenceVerdict(finding, listed)).toMatchObject({
      importable: true,
      license: "Apache-2.0",
    });
    const proprietary = findLicence({
      statement: "Proprietary. LICENSE.txt has complete terms",
      itemFiles: [file("LICENSE.txt", "© 2026 Acme. All rights reserved. You may not copy this.")],
      repositoryFiles: [file("LICENSE", MIT)],
    });
    expect(licenceVerdict(proprietary, listed)).toEqual({
      importable: false,
      reason: "unknown",
      unknown: [{ kind: "file", path: "LICENSE.txt" }],
    });
  });

  it("calls prose that names no file unknown, whatever the repository says", () => {
    const finding = findLicence({
      statement: "Free for personal use",
      itemFiles: [],
      repositoryFiles: [file("LICENSE", MIT)],
    });
    expect(licenceVerdict(finding, listed)).toEqual({
      importable: false,
      reason: "unknown",
      unknown: [{ kind: "statement", text: "Free for personal use" }],
    });
  });

  it("applies both when license: and the item's file disagree: the stricter reading", () => {
    const disagree = findLicence({
      statement: "MIT",
      itemFiles: [file("LICENSE", steward("GPL-3.0-only"))],
      repositoryFiles: [],
    });
    expect(licenceVerdict(disagree, listed)).toMatchObject({
      importable: false,
      reason: "not-listed",
      license: "MIT AND GPL-3.0-only",
      missing: ["GPL-3.0-only"],
    });
    expect(licenceVerdict(disagree, [...listed, "GPL-3.0-only"])).toMatchObject({
      importable: true,
      license: "MIT AND GPL-3.0-only",
    });
    const agree = findLicence({
      statement: "mit",
      itemFiles: [file("LICENSE", MIT)],
      repositoryFiles: [],
    });
    expect(licenceVerdict(agree, listed)).toMatchObject({ importable: true, license: "MIT" });
  });

  it("records the form the author wrote, not a narrower one", () => {
    const finding = findLicence({
      statement: "GPL-3.0-or-later",
      itemFiles: [],
      repositoryFiles: [],
    });
    expect(licenceVerdict(finding, [...listed, "GPL-3.0-only"])).toMatchObject({
      importable: true,
      license: "GPL-3.0-or-later",
    });
  });

  it("refuses a licence off the list, naming it", () => {
    const finding = findLicence({
      statement: null,
      itemFiles: [],
      repositoryFiles: [file("COPYING", steward("CC-BY-NC-4.0"))],
    });
    expect(licenceVerdict(finding, listed)).toMatchObject({
      importable: false,
      reason: "not-listed",
      license: "CC-BY-NC-4.0",
      missing: ["CC-BY-NC-4.0"],
    });
  });

  it("calls a modified licence file unknown, and refuses it", () => {
    const finding = findLicence({
      statement: null,
      itemFiles: [],
      repositoryFiles: [file("LICENSE", `${MIT}\nNo commercial use.\n`)],
    });
    expect(licenceVerdict(finding, listed)).toEqual({
      importable: false,
      reason: "unknown",
      unknown: [{ kind: "file", path: "LICENSE" }],
    });
  });
});
