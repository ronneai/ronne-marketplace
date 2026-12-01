import { STEWARD_TEXTS } from "./licence-texts";
import { compileTemplate, type Template } from "./template";
import { plainLines, words } from "./words";

/**
 * The licences imports know (154): the ones root may put on the instance's list, and the ones a
 * LICENSE file is recognised as. The long ones are their stewards' texts, verbatim
 * (licence-texts.ts, `pnpm data:licence-texts`), with the parts people leave out or fill in marked
 * here; the short permissive ones are written below, from the Open Source Initiative's copies, with
 * the holder's name and the bullets left open.
 */
export type LicenceKind =
  | "permissive"
  | "public-domain"
  | "attribution"
  | "weak-copyleft"
  | "copyleft"
  | "non-commercial"
  | "no-derivatives";

export type Licence = {
  /** Its SPDX id, as the manifest records it. */
  id: string;
  name: string;
  kind: LicenceKind;
  /** Other SPDX ids that mean it, the deprecated and `-or-later` forms among them. */
  aliases: readonly string[];
};

/** What the instance's list holds until root changes it (154's spec). */
export const DEFAULT_IMPORT_LICENCES: readonly string[] = [
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "Unlicense",
  "CC0-1.0",
  "CC-BY-4.0",
];

const MIT_WARRANTY = `THE {{one:SOFTWARE IS|MATERIALS ARE}} PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL {{any:1-12:THE AUTHORS OR COPYRIGHT HOLDERS}} BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE {{one:SOFTWARE|MATERIALS}} OR THE USE OR OTHER DEALINGS IN THE {{one:SOFTWARE|MATERIALS}}.`;

const MIT_GRANT = `Permission is hereby granted, free of charge, to any person obtaining a copy of {{one:this software and associated documentation files|this source file}} (the "{{one:Software|Materials}}"), to deal in the {{one:Software|Materials}} without restriction, including without limitation {{opt}}on{{/opt}} the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the {{one:Software|Materials}}, and to permit persons to whom the {{one:Software|Materials}} is furnished to do so`;

const ISC_WARRANTY = `THE SOFTWARE IS PROVIDED "AS IS" AND {{any:1-8:THE AUTHOR}} DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL {{any:1-8:THE AUTHOR}} BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;

const BSD_START = `Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

{{bullet}} Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

{{bullet}} Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.`;

const BSD_WARRANTY = `THIS SOFTWARE IS PROVIDED {{any:0-12:BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS}} "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL {{any:1-12:THE COPYRIGHT HOLDER OR CONTRIBUTORS}} BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

const WRITTEN: Readonly<Record<string, string>> = {
  MIT: `${MIT_GRANT}, subject to the following conditions:

The above copyright notice and this permission notice {{opt}}(including the next paragraph){{/opt}} shall be included in all copies or substantial portions of the {{one:Software|Materials}}.

${MIT_WARRANTY}`,
  "MIT-0": `${MIT_GRANT}.

${MIT_WARRANTY}`,
  ISC: `Permission to use, copy, modify, {{one:and/or|and}} distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

${ISC_WARRANTY}`,
  "0BSD": `Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted.

${ISC_WARRANTY}`,
  "BSD-2-Clause": `${BSD_START}

${BSD_WARRANTY}`,
  "BSD-3-Clause": `${BSD_START}

{{bullet}} Neither the name of {{any:1-20:the copyright holder}} nor the names of {{any:1-4:its}} contributors may be used to endorse or promote products derived from this software without {{opt}}specific{{/opt}} prior written permission.

${BSD_WARRANTY}`,
  Zlib: `This software is provided 'as-is', without any express or implied warranty. In no event will the authors be held liable for any damages arising from the use of this software.

Permission is granted to anyone to use this software for any purpose, including commercial applications, and to alter it and redistribute it freely, subject to the following restrictions:

{{bullet}} The origin of this software must not be misrepresented; you must not claim that you wrote the original software. If you use this software in a product, an acknowledgment in the product documentation would be appreciated but is not required.

{{bullet}} Altered source versions must be plainly marked as such, and must not be misrepresented as being the original software.

{{bullet}} This notice may not be removed or altered from any source distribution.`,
};

/**
 * The parts of a steward's text that LICENSE files often leave out: each from the line holding
 * `from` to the line before the one holding `to`, or through the one holding `through`, or to the
 * end; its `<…>` and `[…]` blanks open to any words.
 */
type OptionalPart = { from: string; to?: string; through?: string };

const OPTIONAL: Readonly<Record<string, readonly OptionalPart[]>> = {
  "Apache-2.0": [{ from: "APPENDIX: How to apply the Apache License" }],
  "MPL-2.0": [{ from: "Exhibit A - Source Code Form License Notice" }],
  "GPL-2.0-only": [{ from: "How to Apply These Terms to Your New Programs" }],
  "GPL-3.0-only": [{ from: "How to Apply These Terms to Your New Programs" }],
  "LGPL-2.1-only": [{ from: "How to Apply These Terms to Your New Libraries" }],
  "AGPL-3.0-only": [{ from: "How to Apply These Terms to Your New Programs" }],
  "BSL-1.0": [{ from: "Boost Software License - Version 1.0", to: "Permission is hereby granted" }],
  Unlicense: [{ from: "For more information, please refer to" }],
  ...Object.fromEntries(
    [
      "CC-BY-4.0",
      "CC-BY-SA-4.0",
      "CC-BY-NC-4.0",
      "CC-BY-NC-SA-4.0",
      "CC-BY-ND-4.0",
      "CC-BY-NC-ND-4.0",
    ].map((id) => [
      id,
      [
        {
          from: 'Creative Commons Corporation ("Creative Commons") is not a law firm',
          through: "International Public License",
        },
        { from: "Creative Commons is not a party to its public" },
      ],
    ]),
  ),
};

/**
 * Older copies people still ship, as choices beside the steward's words: GNU's licences with the
 * Free Software Foundation's postal address (and "Ty Coon") before GNU moved to web addresses.
 */
const GNU_OLD_COPIES: readonly [string, string][] = [
  [
    "if not, see <https://www.gnu.org/licenses/>.",
    "if not, {{one:see <https://www.gnu.org/licenses/>|write to the Free Software Foundation, Inc., 51 Franklin Street, Fifth Floor, Boston, MA 02110-1301 USA|write to the Free Software Foundation, Inc., 59 Temple Place, Suite 330, Boston, MA 02111-1307 USA|write to the Free Software Foundation, Inc., 675 Mass Ave, Cambridge, MA 02139, USA}}.",
  ],
  ["<signature of Moe Ghoul>", "{{one:signature of Moe Ghoul|signature of Ty Coon}}"],
  ["Moe Ghoul, President of Vice", "{{one:Moe Ghoul|Ty Coon}}, President of Vice"],
];

const VARIANTS: Readonly<Record<string, readonly [string, string][]>> = {
  // Older copies send readers to GNU's philosophy pages for why not to use the LGPL.
  "GPL-3.0-only": [
    [
      "<https://www.gnu.org/licenses/why-not-lgpl.html>",
      "{{one:<https://www.gnu.org/licenses/why-not-lgpl.html>|<https://www.gnu.org/philosophy/why-not-lgpl.html>}}",
    ],
  ],
  "GPL-2.0-only": GNU_OLD_COPIES,
  "LGPL-2.1-only": GNU_OLD_COPIES,
};

const lineStart = (text: string, at: number): number => text.lastIndexOf("\n", at) + 1;

/**
 * `<…>` and `[…]` on one line, up to 120 characters, become `{{any:0-30:…}}`, their own words the
 * usual ones, but for addresses.
 */
const openBlanks = (text: string): string => {
  let out = "";
  let at = 0;
  while (at < text.length) {
    // Markup already there (a variant's choices) is kept as it is.
    if (text.startsWith("{{", at)) {
      const close = text.indexOf("}}", at);
      if (close > at) {
        out += text.slice(at, close + 2);
        at = close + 2;
        continue;
      }
    }
    const character = text[at];
    const closing = character === "<" ? ">" : character === "[" ? "]" : null;
    const end = closing ? text.indexOf(closing, at) : -1;
    const newline = text.indexOf("\n", at);
    // An address in a blank's brackets (`<https://www.gnu.org/licenses/>`) is kept, word for word.
    const address = text.startsWith("<http", at);
    if (closing && !address && end > at && end - at <= 120 && (newline < 0 || end < newline)) {
      // The blank's own words are its usual ones: left as it is, it isn't reported.
      let usual = "";
      for (const c of text.slice(at + 1, end)) usual += ":{}|".includes(c) ? " " : c;
      out += ` {{any:0-30:${usual}}} `;
      at = end + 1;
    } else {
      out += character;
      at += 1;
    }
  }
  return out;
};

/** A steward's text with its optional parts marked, ready to compile. */
export const stewardMarkup = (id: string, text: string): string => {
  let out = plainLines(text);
  for (const [from, to] of VARIANTS[id] ?? []) {
    if (!out.includes(from)) throw new Error(`${id}: "${from}" isn't in its text`);
    out = out.replaceAll(from, to);
  }
  // From the last part back, so the earlier positions stay where they are.
  const parts = [...(OPTIONAL[id] ?? [])].reverse();
  for (const part of parts) {
    const fromAt = out.indexOf(part.from);
    if (fromAt < 0) throw new Error(`${id}: "${part.from}" isn't in its text`);
    const start = lineStart(out, fromAt);
    let end = out.length;
    const until = part.to ?? part.through;
    if (until) {
      const untilAt = out.indexOf(until, fromAt + part.from.length);
      if (untilAt < 0) throw new Error(`${id}: "${until}" isn't in its text`);
      end = part.to ? lineStart(out, untilAt) : out.indexOf("\n", untilAt) + 1;
    }
    out = `${out.slice(0, start)}\n{{opt}}\n${openBlanks(out.slice(start, end))}\n{{/opt}}\n${out.slice(end)}`;
  }
  return out;
};

export const LICENCES: readonly Licence[] = [
  { id: "MIT", name: "MIT License", kind: "permissive", aliases: ["Expat"] },
  { id: "MIT-0", name: "MIT No Attribution", kind: "permissive", aliases: [] },
  { id: "Apache-2.0", name: "Apache License 2.0", kind: "permissive", aliases: [] },
  {
    id: "BSD-2-Clause",
    name: 'BSD 2-Clause "Simplified" License',
    kind: "permissive",
    aliases: [],
  },
  {
    id: "BSD-3-Clause",
    name: 'BSD 3-Clause "New" or "Revised" License',
    kind: "permissive",
    aliases: [],
  },
  { id: "ISC", name: "ISC License", kind: "permissive", aliases: [] },
  { id: "0BSD", name: "BSD Zero Clause License", kind: "permissive", aliases: [] },
  { id: "Zlib", name: "zlib License", kind: "permissive", aliases: [] },
  { id: "BSL-1.0", name: "Boost Software License 1.0", kind: "permissive", aliases: [] },
  { id: "Unlicense", name: "The Unlicense", kind: "public-domain", aliases: [] },
  {
    id: "CC0-1.0",
    name: "Creative Commons Zero v1.0 Universal",
    kind: "public-domain",
    aliases: [],
  },
  { id: "CC-BY-4.0", name: "Creative Commons Attribution 4.0", kind: "attribution", aliases: [] },
  { id: "MPL-2.0", name: "Mozilla Public License 2.0", kind: "weak-copyleft", aliases: [] },
  {
    id: "LGPL-2.1-only",
    name: "GNU Lesser General Public License v2.1",
    kind: "weak-copyleft",
    aliases: ["LGPL-2.1", "LGPL-2.1-or-later", "LGPL-2.1+"],
  },
  {
    id: "LGPL-3.0-only",
    name: "GNU Lesser General Public License v3.0",
    kind: "weak-copyleft",
    aliases: ["LGPL-3.0", "LGPL-3.0-or-later", "LGPL-3.0+"],
  },
  {
    id: "GPL-2.0-only",
    name: "GNU General Public License v2.0",
    kind: "copyleft",
    aliases: ["GPL-2.0", "GPL-2.0-or-later", "GPL-2.0+"],
  },
  {
    id: "GPL-3.0-only",
    name: "GNU General Public License v3.0",
    kind: "copyleft",
    aliases: ["GPL-3.0", "GPL-3.0-or-later", "GPL-3.0+"],
  },
  {
    id: "AGPL-3.0-only",
    name: "GNU Affero General Public License v3.0",
    kind: "copyleft",
    aliases: ["AGPL-3.0", "AGPL-3.0-or-later", "AGPL-3.0+"],
  },
  {
    id: "CC-BY-SA-4.0",
    name: "Creative Commons Attribution-ShareAlike 4.0",
    kind: "copyleft",
    aliases: [],
  },
  {
    id: "CC-BY-NC-4.0",
    name: "Creative Commons Attribution-NonCommercial 4.0",
    kind: "non-commercial",
    aliases: [],
  },
  {
    id: "CC-BY-NC-SA-4.0",
    name: "Creative Commons Attribution-NonCommercial-ShareAlike 4.0",
    kind: "non-commercial",
    aliases: [],
  },
  {
    id: "CC-BY-NC-ND-4.0",
    name: "Creative Commons Attribution-NonCommercial-NoDerivatives 4.0",
    kind: "non-commercial",
    aliases: [],
  },
  {
    id: "CC-BY-ND-4.0",
    name: "Creative Commons Attribution-NoDerivatives 4.0",
    kind: "no-derivatives",
    aliases: [],
  },
];

/**
 * SPDX ids that name no licence that allows reuse: `NONE` (the author grants none) and
 * `NOASSERTION` (nothing is said), and the exceptions (SPDX 3.29.0's exceptions list) whose ids
 * don't say `-exception`, as they add to a licence without being one. Never on root's list, never
 * allowed when an item's `license:` names them.
 */
export const NOT_LICENCES: ReadonlySet<string> = new Set([
  ...["none", "noassertion"],
  ...["google-patent-webm", "gpl-cc-1.0", "linux-syscall-note", "llgpl", "shl-2.0", "shl-2.1"],
]);

/** Whether an SPDX id names no licence (see NOT_LICENCES), an exception, or a bare document. */
export const isNotALicence = (id: string): boolean => {
  // A `+` ("or later") belongs only after a licence: `NONE+` is still none.
  const lower = (id.endsWith("+") ? id.slice(0, -1) : id).toLowerCase();
  if (NOT_LICENCES.has(lower) || lower.startsWith("documentref-")) return true;
  // `-exception` at the end or before a version: `LLVM-exception`, `Classpath-exception-2.0`.
  for (let at = lower.indexOf("-exception"); at >= 0; at = lower.indexOf("-exception", at + 1)) {
    const after = lower.slice(at + "-exception".length);
    if (after === "" || after.startsWith("-")) return true;
  }
  return false;
};

const BY_ID = new Map<string, Licence>();
for (const licence of LICENCES)
  for (const name of [licence.id, ...licence.aliases]) BY_ID.set(name.toLowerCase(), licence);

/** The catalogue's licence an SPDX id names, whatever its case or form; undefined for others. */
export const licenceFor = (id: string): Licence | undefined => BY_ID.get(id.toLowerCase());

/** The words of an SPDX id spelling it is written in, as `words` reads them (`gpl-3.0-or-later`). */
export const spdxSpelling = (id: string): string => {
  const licence = licenceFor(id);
  if (!licence) return id;
  return (
    [licence.id, ...licence.aliases].find((name) => name.toLowerCase() === id.toLowerCase()) ?? id
  );
};

/** Words any licence's title may use: its version, date, and "license". */
const ANY_TITLE = ["the", "license", "licenses", "version", "v", "spdx", "identifier", "deed"];

/** More words a licence's own title may use than its id and name hold. */
const MORE_TITLE: Readonly<Record<string, readonly string[]>> = {
  MIT: ["x11", "expat"],
  "BSD-2-Clause": ["freebsd"],
  "BSD-3-Clause": ["modified"],
  "Apache-2.0": ["apache"],
  "CC0-1.0": ["legal", "code", "universal", "cc0"],
  Zlib: ["libpng"],
  "MPL-2.0": ["mpl"],
};

const GNU_TITLE = ["gnu", "or", "later", "only", "gpl", "lgpl", "agpl"];
const CC_TITLE = ["creative", "commons", "legal", "code", "international", "public", "cc", "by"];

/**
 * Whether lines above a text that matched the licence only name it: every word is one its own id,
 * name or title holds, a number or a month. `MIT License - Noncommercial Only` above MIT's text
 * names another licence, and the text is then unknown.
 */
export const namesOnly = (id: string, titles: readonly (readonly string[])[]): boolean => {
  const licence = LICENCES.find((known) => known.id === id);
  if (!licence) return false;
  const allowed = new Set([
    ...ANY_TITLE,
    ...[licence.id, licence.name, ...licence.aliases].flatMap(words),
    ...(MORE_TITLE[id] ?? []),
    ...(id.includes("GPL") ? GNU_TITLE : []),
    ...(id.startsWith("CC") ? CC_TITLE : []),
  ]);
  const month = (word: string) => MONTH_NAMES.includes(word);
  const number = (word: string) => word !== "" && [...word].every((c) => c >= "0" && c <= "9");
  return titles.every((title) =>
    title.every((word) => allowed.has(word) || number(word) || month(word)),
  );
};

const MONTH_NAMES = [
  ...["january", "february", "march", "april", "may", "june", "july", "august", "september"],
  ...["october", "november", "december"],
];

let compiled: ReadonlyMap<string, Template> | null = null;

/** Every licence's template, compiled once. */
export const licenceTemplates = (): ReadonlyMap<string, Template> => {
  if (compiled) return compiled;
  const out = new Map<string, Template>();
  for (const licence of LICENCES) {
    const steward = STEWARD_TEXTS[licence.id];
    const markup = WRITTEN[licence.id] ?? (steward ? stewardMarkup(licence.id, steward) : null);
    if (!markup) throw new Error(`${licence.id} has no text`);
    out.set(licence.id, compileTemplate(markup));
  }
  compiled = out;
  return out;
};
