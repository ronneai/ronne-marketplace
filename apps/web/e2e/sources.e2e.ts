import { expect, type Page, test } from "@playwright/test";
import { E2E_PASSWORD, E2E_USERS } from "./users";

/**
 * Feature 201: root turns imports on for the local Gitea (`pnpm test:git:up`), links a public
 * repository there with the Read use, opens it under External sources, ticks two skills and presses
 * Import…, and lands on /import at the Into step with both ticked. Its own root signs in once
 * (the sign-in limit, docs/knowledge/e2e-sign-in-limit.md).
 */
const SERVER = process.env.TEST_GIT_SERVER_URL ?? "http://127.0.0.1:53000";
const ADMIN = "Basic " + Buffer.from("ronne:ronne-test-git").toString("base64");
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

const gitea = async (path: string, body: unknown) => {
  const response = await fetch(`${SERVER}/api/v1${path}`, {
    method: "POST",
    headers: { authorization: ADMIN, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
};

const signIn = async (page: Page) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(E2E_USERS.sourcesRoot);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
};

test("root opens a source, ticks two items, and Import… lands at Into with both", async ({
  page,
}) => {
  const name = `src-${Date.now()}`;
  await gitea("/user/repos", { name, private: false, auto_init: true, default_branch: "main" });
  const skill = (id: string) => `---\nname: ${id}\ndescription: Does ${id}.\n---\n# ${id}\n`;
  const files: [string, string][] = [
    ["skills/src-pdf/SKILL.md", skill("src-pdf")],
    ["skills/src-docx/SKILL.md", skill("src-docx")],
    ["LICENSE", MIT],
  ];
  for (const [path, content] of files)
    await gitea(`/repos/ronne/${name}/contents/${path}`, {
      content: Buffer.from(content).toString("base64"),
      branch: "main",
      message: path,
    });
  const url = `${SERVER}/ronne/${name}.git`;
  const host = new URL(SERVER).host;

  await signIn(page);
  await page.goto("/admin/settings?tab=imports");
  const settings = page.getByRole("form", { name: "Imports" });
  await settings.getByLabel("Allow imports").check();
  const hosts = settings.getByRole("textbox", { name: "Hosts imports may fetch from" });
  await hosts.fill(host);
  await hosts.press("Enter");
  await expect(settings.getByRole("list", { name: "Hosts" }).getByText(host)).toBeVisible();
  await settings.getByRole("button", { name: "Save" }).click();
  // Another file may have saved the same settings on this server first: then nothing changes.
  await expect(page.getByText(/(Imports saved|Nothing changed)\./).first()).toBeVisible();

  // A public repository, read without a token.
  await page.goto("/admin/settings?tab=git");
  await page.getByRole("button", { name: "Add repository" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a git repository" });
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByLabel("Address", { exact: true }).fill(url);
  await dialog.getByLabel("Used for", { exact: true }).selectOption("read");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  // External sources is in the sidebar now that imports are on.
  await page.goto("/");
  await page.getByRole("link", { name: "External sources" }).first().click();
  await expect(page).toHaveURL(/\/sources$/);
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(/\/sources\/[0-9A-Z]{26}$/);
  await expect(page.getByText("Licence: MIT").first()).toBeVisible();
  await expect(page.getByText(/^Read .*, commit [0-9a-f]{7}\.$/)).toBeVisible();
  // The repository on its host, in a new tab, beside Refresh.
  const open = page.getByRole("link", { name: `Open ${name} on its host (opens in a new tab)` });
  await expect(open).toHaveAttribute("href", `${SERVER}/ronne/${name}`);
  await expect(open).toHaveAttribute("target", "_blank");
  await page.getByRole("checkbox", { name: "Choose skills/src-pdf" }).check();
  await page.getByRole("checkbox", { name: "Choose skills/src-docx" }).check();
  await page.getByRole("button", { name: "Import…" }).click();

  await expect(page).toHaveURL(/\/import\?source=/);
  await expect(
    page.getByText(`From ${name}: the items you ticked on its source page.`),
  ).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Import skills/src-pdf" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Import skills/src-docx" })).toBeChecked();
  await expect(page.getByLabel("Into scope")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import 2 items" })).toBeEnabled();
});
