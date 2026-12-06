import { expect, type Page, test } from "@playwright/test";
import { E2E_PASSWORD, E2E_USERS } from "./users";

/**
 * Feature 152: root adds a git repository against a real git server (the local Gitea of
 * `pnpm test:git:up`, on this machine: any git URL is taken), tests its connection, saves
 * it, and sees the token kept, never shown. A wrong token and a branch not there yet give their
 * own answers. Its own root signs in once (the sign-in limit, docs/knowledge/e2e-sign-in-limit.md).
 */
const SERVER = process.env.TEST_GIT_SERVER_URL ?? "http://127.0.0.1:53000";
const ADMIN = "Basic " + Buffer.from("ronne:ronne-test-git").toString("base64");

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
  await page.getByLabel("Email").fill(E2E_USERS.gitRoot);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
};

test("root adds a git repository, tests it against a git server, and saves it", async ({
  page,
}) => {
  const name = `e2e-${Date.now()}`;
  await gitea("/user/repos", { name, private: true, auto_init: true, default_branch: "main" });
  const token: string = (
    await gitea("/users/ronne/tokens", { name: `e2e-${name}`, scopes: ["write:repository"] })
  ).sha1;
  const url = `${SERVER}/ronne/${name}.git`;
  const host = new URL(SERVER).host;

  await signIn(page);
  await page.goto("/admin/settings?tab=git");
  await expect(page.getByText("No repository is linked yet.")).toBeVisible();
  await page.getByRole("button", { name: "Add repository" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a git repository" });
  await dialog.getByLabel("Name", { exact: true }).fill("plugins");
  await dialog.getByLabel("Address", { exact: true }).fill(url);
  // Gitea takes a token with its owner's user name.
  await dialog.getByLabel("User name", { exact: true }).fill("ronne");
  await dialog.getByLabel("Token", { exact: true }).fill("not-the-token");

  // A wrong token, then the right one.
  await dialog.getByRole("button", { name: "Test connection" }).click();
  await expect(dialog.getByText("The token was refused.")).toBeVisible();
  // A save connects first, and keeps nothing the host refuses.
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Not saved: the host refused the token.")).toBeVisible();
  await dialog.getByLabel("Token", { exact: true }).fill(token);
  await dialog.getByRole("button", { name: "Test connection" }).click();
  await expect(dialog.getByText(`Reached ${host}, branch main found.`)).toBeVisible();
  // Gitea isn't a host Ronne asks about its visibility.
  await expect(
    dialog.getByText("Ronne couldn't read whether this repository is private."),
  ).toBeVisible();

  // A repository that isn't there, and a host that doesn't answer.
  await dialog.getByLabel("Address", { exact: true }).fill(`${SERVER}/ronne/${name}-missing.git`);
  await dialog.getByRole("button", { name: "Test connection" }).click();
  await expect(
    dialog.getByText("The repository wasn't found, or the token can't see it."),
  ).toBeVisible();
  await dialog.getByLabel("Address", { exact: true }).fill("http://127.0.0.1:1/ronne/x.git");
  await dialog.getByRole("button", { name: "Test connection" }).click();
  await expect(dialog.getByText("Couldn't reach 127.0.0.1:1.")).toBeVisible();
  // Plain http:// only on a host the operator lists (211; the harness lists 127.0.0.1).
  await dialog.getByLabel("Address", { exact: true }).fill("http://git.example.com/ronne/x.git");
  await dialog.getByRole("button", { name: "Test connection" }).click();
  await expect(
    dialog.getByText("The address must start with https://.", { exact: false }),
  ).toBeVisible();
  await dialog.getByLabel("Address", { exact: true }).fill(url);

  // A branch that isn't there yet.
  await dialog.getByLabel("Branch", { exact: true }).fill("plugins");
  await dialog.getByRole("button", { name: "Test connection" }).click();
  await expect(dialog.getByText(`Reached ${host}; there's no branch plugins yet.`)).toBeVisible();

  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("row", { name: /plugins/ });
  await expect(row).toContainText("Token set");
  await expect(row).toContainText("Push");
  // Never the token, on the page or in it.
  expect(await page.content()).not.toContain(token);

  // Its kept token is used by Test connection when none is typed.
  await page.getByRole("button", { name: "Edit plugins" }).click();
  const edit = page.getByRole("dialog", { name: "Edit plugins" });
  await expect(edit.getByLabel("Token", { exact: true })).toHaveValue("");
  await expect(edit.getByText("A token is kept.", { exact: false })).toBeVisible();
  await edit.getByRole("button", { name: "Test connection" }).click();
  await expect(edit.getByText(`Reached ${host}; there's no branch plugins yet.`)).toBeVisible();
  await edit.getByRole("button", { name: "Cancel" }).click();

  // Removed, after asking.
  await page.getByRole("button", { name: "Remove plugins" }).click();
  await page
    .getByRole("dialog", { name: "Remove plugins?" })
    .getByRole("button", {
      name: "Remove repository",
    })
    .click();
  await expect(page.getByText("No repository is linked yet.")).toBeVisible();
});
