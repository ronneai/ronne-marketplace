import { expect, type Page, test } from "@playwright/test";
import { E2E_PASSWORD, E2E_USERS } from "./users";

/**
 * Feature 154: root turns imports on for the local Gitea (`pnpm test:git:up`; an internal host,
 * fetched once listed), imports a skill under an MIT licence from it, submits the draft, and sees
 * the *Imported* flag and where it came from on the review page. Its own root signs in once (the
 * sign-in limit, docs/knowledge/e2e-sign-in-limit.md).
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
  await page.getByLabel("Email").fill(E2E_USERS.importRoot);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
};

test("root imports a skill from a git server, submits it, and review shows where it came from", async ({
  page,
}) => {
  const name = `imp-${Date.now()}`;
  await gitea("/user/repos", { name, private: false, auto_init: true, default_branch: "main" });
  const files: [string, string][] = [
    ["skills/e2e-pdf/SKILL.md", "---\nname: e2e-pdf\ndescription: Fills PDF forms.\n---\n# PDF\n"],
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
  // The hosts are chips (HostChips): a host typed and Enter makes one.
  const hosts = settings.getByRole("textbox", { name: "Hosts imports may fetch from" });
  for (const each of ["github.com", host]) {
    await hosts.fill(each);
    await hosts.press("Enter");
  }
  await expect(settings.getByRole("list", { name: "Hosts" }).getByText(host)).toBeVisible();
  await settings.getByRole("button", { name: "Save" }).click();
  // Another file may have saved the same settings on this server first: then nothing changes.
  await expect(page.getByText(/(Imports saved|Nothing changed)\./).first()).toBeVisible();

  await page.goto("/import");
  await page.getByLabel("Repository", { exact: true }).fill(url);
  await page.getByRole("button", { name: "Look" }).click();
  await expect(page.getByText("Licence: MIT")).toBeVisible();
  await expect(page.getByText("Copyright (c) 2026 Jane Doe")).toBeVisible();
  await page.getByRole("checkbox", { name: "Import skills/e2e-pdf" }).check();
  await page.getByRole("button", { name: "Import 1 item" }).click();
  await expect(page.getByText(/1 draft ready/)).toBeVisible();
  await page.getByRole("link", { name: "e2e-pdf" }).click();

  await page.getByRole("button", { name: "Submit for review" }).click();
  const dialog = page.getByRole("dialog", { name: "Submit for review" });
  await dialog.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByText(/Submitted for review on/)).toBeVisible();

  const id = new URL(page.url()).pathname.split("/").at(-1);
  await page.goto(`/reviews/${id}`);
  const imported = page.getByRole("region", { name: "Imported" });
  await expect(imported.getByText("Imported", { exact: true }).last()).toBeVisible();
  await expect(imported).toContainText(`Imported from ${host}/ronne/${name}, skills/e2e-pdf at`);
  await expect(imported).toContainText("MIT.");
  await expect(imported).toContainText("Copyright (c) 2026 Jane Doe");
});
