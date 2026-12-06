import { expect, test } from "@playwright/test";
import {
  E2E_PASSWORD,
  E2E_RMK_ITEMS,
  E2E_SCOPE,
  E2E_SKILL,
  E2E_USAGE_PEAK,
  E2E_USERS,
} from "./users";

test("a user searches from the home page, filters by type, reads a skill's contents and README, and copies the install command", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(E2E_USERS.browser);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);

  // A workspace's scope opens its items (208): the catalogue, filtered to that workspace and scope.
  await page.goto("/workspaces/global");
  await page.getByRole("link", { name: `@${E2E_SCOPE}`, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/catalogue\\?scope=${E2E_SCOPE}&workspace=global$`));
  const filters = page.getByRole("list", { name: "Active filters" });
  await expect(filters).toContainText(`@${E2E_SCOPE}`);
  await expect(
    page.getByRole("link", { name: `@${E2E_SCOPE}/${E2E_SKILL}`, exact: true }),
  ).toBeVisible();
  // The breadcrumb leads back to the workspace's scopes, and on to every workspace.
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs).toContainText(`@${E2E_SCOPE}`);
  await crumbs.getByRole("link", { name: "global", exact: true }).click();
  await expect(page).toHaveURL(/\/workspaces\/global$/);
  await page.goBack();
  await crumbs.getByRole("link", { name: "Workspaces", exact: true }).click();
  await expect(page).toHaveURL(/\/workspaces$/);

  // The home page lists what's new, and its search box leads into the catalogue.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Recently published" })).toBeVisible();
  await page.getByLabel("Search the catalogue").fill("security");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/catalogue\?q=security/);
  // Filters (owner, 2026-10-02): a panel with the types (collapsed until some are chosen), scope
  // and tool; the active ones beside it. Several types can be chosen.
  await page.locator("summary", { hasText: "Filters" }).click();
  await page.locator("summary", { hasText: "Type" }).click();
  await page.getByRole("checkbox", { name: /^Skill/ }).check();
  await page.getByRole("checkbox", { name: /^Rule/ }).check();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/type=skill/);
  await expect(page).toHaveURL(/type=rule/);
  await expect(page).toHaveURL(/q=security/);
  const active = page.getByRole("list", { name: "Active filters" });
  await active.getByRole("link", { name: "Remove the Rule filter" }).click();
  await expect(page).not.toHaveURL(/type=rule/);
  await expect(active.getByRole("link", { name: "Remove the Skill filter" })).toBeVisible();
  // Sort: what each puts first.
  await page.locator("summary", { hasText: "Sort:" }).click();
  await page.getByRole("link", { name: /Most installed/ }).click();
  await expect(page).toHaveURL(/sort=installs/);
  await expect(page).toHaveURL(/type=skill/);

  const name = `@${E2E_SCOPE}/${E2E_SKILL}`;
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByText("license MIT · #security · #owasp")).toBeVisible();

  // Usage (047): the seeded runs pass the minimum, so the Overview shows them, with the peak.
  const peakDay = new Date(Date.now() - 3 * 86_400_000).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const usage = page.getByRole("region", { name: "Usage, last 14 days" });
  await expect(usage.getByText(`Peak: ${E2E_USAGE_PEAK} on ${peakDay}`)).toBeVisible();
  await expect(usage.getByText("Claude Code", { exact: true })).toBeVisible();
  await expect(page.getByText("Runs, 30 days")).toBeVisible();

  // Overview (044): a summary, then the skill's SKILL.md as released, rendered with its
  // frontmatter, and the other files as links into Files.
  const nav = page.getByRole("navigation", { name: "Item" });
  await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("region", { name: "Package verification" })).toBeVisible();
  const skill = page.getByRole("region", { name: "SKILL.md" });
  await expect(skill.getByRole("heading", { name: "Scanning for secrets" })).toBeVisible();
  await expect(skill.getByLabel("Frontmatter")).toContainText(E2E_SKILL);
  await expect(page.getByRole("link", { name: "README.md" })).toBeVisible();

  // Install is on the Overview (045), with a quick --target for each tool.
  const install = page.getByRole("region", { name: "Install" });
  await install.getByRole("button", { name: "copy" }).first().click();
  await expect(install.getByText("copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`rmk install ${name}`);
  await install.getByRole("button", { name: `Copy rmk install ${name} --target codex` }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `rmk install ${name} --target codex`,
  );

  // The other tabs are links of their own.
  await nav.getByRole("link", { name: "README" }).click();
  await expect(page.getByRole("heading", { name: "Secret scanner" })).toBeVisible();

  // Files: every file as released; the selection is in the URL, so it can be linked.
  await nav.getByRole("link", { name: "Files" }).click();
  const files = page.getByRole("navigation", { name: "Files of this version" });
  await expect(files.getByRole("button", { name: /SKILL\.md/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  // The exact source, a tab away from the rendered view.
  const source = page.getByRole("region", { name: "SKILL.md" });
  await source.getByRole("tab", { name: "Source" }).click();
  await expect(source.getByText("# Scanning for secrets")).toBeVisible();
  await files.getByRole("button", { name: /ronne\.yaml/ }).click();
  await expect(page).toHaveURL(/file=ronne\.yaml/);
  const manifest = page.getByRole("region", { name: "ronne.yaml" });
  await expect(manifest.getByText("version: 1.0.0")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "ronne.yaml" })).toBeVisible();
});

test("the search forgives a typo, and puts the best match first (142)", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(E2E_USERS.searcher);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);

  // "scaner" is no part of any name, so only the search index finds "secret-scanner" (one letter
  // missing); until its first build ends the catalogue answers as before, so try again until then.
  const name = `@${E2E_SCOPE}/${E2E_SKILL}`;
  await expect(async () => {
    await page.goto("/catalogue?q=scaner");
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible({ timeout: 1_000 });
  }).toPass();
  // With a query, Best match is the sort, first in the menu.
  await expect(page.locator("summary", { hasText: "Sort:" })).toContainText("Best match");
  await page.locator("summary", { hasText: "Sort:" }).click();
  const sorts = page.getByRole("navigation", { name: "Sort" }).getByRole("link");
  await expect(sorts.first()).toContainText("Best match");
  await expect(sorts.first()).toHaveAttribute("aria-current", "page");
});

test("finds an item by a word only in its file, with the file and the word marked (144)", async ({
  page,
}) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(E2E_USERS.searcher);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);

  // "passwords" is only in the seeded skill's SKILL.md. The seed wrote no text for search, so the
  // backfill at the server's start gives it one; try again until it and the index's update are done.
  const name = `@${E2E_SCOPE}/${E2E_SKILL}`;
  await expect(async () => {
    await page.goto("/catalogue?q=passwords&view=list");
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible({ timeout: 1_000 });
  }).toPass();
  const snippet = page.getByTestId("snippet");
  await expect(snippet).toContainText("In SKILL.md:");
  await expect(snippet.locator("mark")).toHaveText("passwords");
  // The grid's card says it in one line.
  await page.goto("/catalogue?q=passwords");
  await expect(page.getByTestId("snippet")).toContainText("SKILL.md");
});

test("an agent's Overview sums it up, shows its prompt and its dependencies on a read-only canvas", async ({
  page,
}) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(E2E_USERS.browser);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);

  await page.goto(`/items/${E2E_SCOPE}/${E2E_RMK_ITEMS.agent}`);
  await expect(page.getByRole("region", { name: "Package verification" })).toBeVisible();
  // Its 3 runs show, with no minimum by default (047); the e2e instance's policy is off.
  const usage = page.getByRole("region", { name: "Usage, last 14 days" });
  await expect(usage.getByText("This instance no longer collects usage")).toBeVisible();
  await usage.getByText("Where do these numbers come from?").click();
  await expect(page.getByRole("link", { name: "Learn more" }).first()).toHaveAttribute(
    "href",
    "https://www.ronne.ai/en/marketplace/docs/usage#reading",
  );
  await expect(page.getByText("fast", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "prompt.md" }).getByText("Review with the kit."),
  ).toBeVisible();
  // The other files link to Files.
  await expect(page.getByRole("link", { name: "ronne.yaml" })).toHaveAttribute(
    "href",
    `/items/${E2E_SCOPE}/${E2E_RMK_ITEMS.agent}?tab=files&file=ronne.yaml`,
  );

  const canvas = page.getByRole("region", { name: "Dependencies" });
  await expect(canvas.getByRole("heading", { name: "Uses 2 items" })).toBeVisible();
  const mcp = `@${E2E_SCOPE}/${E2E_RMK_ITEMS.mcp}`;
  const nodes = canvas.locator(".react-flow__node-dependency");
  await expect(nodes).toHaveCount(2);
  // Read-only: nothing to remove, no range to type, no catalogue to add from.
  await expect(canvas.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  await expect(canvas.getByLabel(`Range of ${mcp}`)).toBeDisabled();
  await expect(page.getByRole("region", { name: "Add from the catalogue" })).toHaveCount(0);

  await nodes.getByRole("link", { name: mcp }).click();
  await expect(page.getByRole("heading", { level: 1, name: mcp })).toBeVisible();
  await expect(page.getByText("KIT_TOKEN (required, secret)")).toBeVisible();
  // The agent depends on this server, so the server's page lists it under Used by (045).
  const agent = `@${E2E_SCOPE}/${E2E_RMK_ITEMS.agent}`;
  await page.getByRole("region", { name: "Used by" }).getByRole("link", { name: agent }).click();
  await expect(page.getByRole("heading", { level: 1, name: agent })).toBeVisible();
});
