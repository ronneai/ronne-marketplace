import { expect, type Page, test } from "@playwright/test";
import { toastWith } from "./toast";
import { E2E_PASSWORD, E2E_USERS } from "./users";

/**
 * Admin › Settings › Search (205): root chooses OpenSearch at an address on this machine (the
 * harness allows 127.0.0.1 in RONNE_SEARCH_HTTP_HOSTS) where nothing listens, confirms the copy,
 * and sees the build waiting with the built-in engine answering; Test connection says the engine
 * couldn't be reached; then Built-in again, at once. Searches never stop meanwhile: Built-in
 * answers them throughout.
 */
const signIn = async (page: Page) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(E2E_USERS.searchRoot);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);
};

test("root chooses an external engine, confirms, tests it, and goes back to Built-in", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/admin/settings?tab=search");
  await expect(page.getByText("Searches are answered by: Built-in.")).toBeVisible();
  const form = page.getByRole("form", { name: "Search engine" });

  await form.getByLabel("Engine").selectOption("opensearch");
  await form.getByLabel("Address").fill("http://127.0.0.1:9");
  await form.getByRole("button", { name: "Save" }).click();
  // Asked first: where the catalogue goes.
  await expect(form.getByText("Copy the catalogue to OpenSearch at 127.0.0.1:9?")).toBeVisible();
  await form.getByRole("button", { name: "Copy and switch" }).click();
  await expect(toastWith(page, "Search engine saved.")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Building the OpenSearch index")).toBeVisible();
  await expect(page.getByText("Searches are answered by: Built-in.")).toBeVisible();
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(
    page.getByText("The test didn't reach the engine: the engine couldn't be reached."),
  ).toBeVisible();

  // The catalogue still searches meanwhile.
  await page.goto("/catalogue?q=e2e");
  await expect(page.getByRole("main")).toBeVisible();

  await page.goto("/admin/settings?tab=search");
  const again = page.getByRole("form", { name: "Search engine" });
  await again.getByLabel("Engine").selectOption("builtin");
  await expect(again.getByText("Also delete the OpenSearch index")).toBeVisible();
  await again.getByRole("button", { name: "Save" }).click();
  await expect(toastWith(page, "Search engine saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Searches are answered by: Built-in.")).toBeVisible();
  await expect(page.getByText("Building the OpenSearch index")).toHaveCount(0);
});
