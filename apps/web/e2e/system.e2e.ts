import { expect, type Page, test } from "@playwright/test";
import { E2E_PASSWORD, E2E_USERS } from "./users";

/**
 * Feature 202 on a desktop browser: root opens Admin › System from the top bar's link and sees
 * its panels; a moderator sees no link and gets a 404. Each person signs in once
 * (docs/knowledge/e2e-sign-in-limit.md).
 */
const signIn = async (page: Page, email: string) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
};

test("root opens the System page from the top bar and sees every panel", async ({ page }) => {
  await signIn(page, E2E_USERS.systemRoot);
  const link = page.locator("header").getByRole("link", { name: "System status" });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/admin\/system$/);
  await expect(page.getByRole("heading", { level: 1, name: "System" })).toBeVisible();
  for (const panel of [
    "Instance",
    "Host",
    "Database",
    "Storage",
    "Services Ronne reaches",
    "Scheduled jobs",
  ])
    await expect(page.getByRole("heading", { level: 2, name: panel })).toBeVisible();
  // The link is marked current on the page, and the sidebar's Admin group has the page too.
  await expect(link).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("complementary").getByRole("link", { name: "System" })).toBeVisible();
  // Refresh reads again: its button says so while it works, then comes back.
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("button", { name: "Refresh" })).toBeEnabled();
  await expect(page.getByRole("heading", { level: 2, name: "Database" })).toBeVisible();
});

test("a moderator sees no System link, and the page is a 404", async ({ page }) => {
  await signIn(page, E2E_USERS.systemModerator);
  await expect(page.locator("header").getByRole("link", { name: "System status" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "System", exact: true })).toHaveCount(0);
  const response = await page.goto("/admin/system");
  expect(response?.status()).toBe(404);
});
