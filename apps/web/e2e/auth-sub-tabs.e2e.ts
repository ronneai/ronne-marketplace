import { expect, test } from "@playwright/test";
import { E2E_PASSWORD, E2E_USERS } from "./users";

type Counted = Window & { viewTransitions: number };

// Authentication's sub-tabs (192): pills whose highlight slides to the next one, through the View
// Transitions API, and which stay above a provider's page with Providers current.
test("a sub-tab click slides the highlight, and a provider's page keeps the sub-tabs", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "the count needs Chromium's document.startViewTransition");
  await page.addInitScript(() => {
    const start = document.startViewTransition?.bind(document);
    (window as unknown as Counted).viewTransitions = 0;
    if (start)
      document.startViewTransition = ((arg: never) => {
        (window as unknown as Counted).viewTransitions += 1;
        return start(arg);
      }) as typeof document.startViewTransition;
  });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(E2E_USERS.socialRoot);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);

  await page.goto("/admin/settings?tab=authentication");
  const subTabs = page.getByRole("navigation", { name: "Authentication", exact: true });
  await subTabs.getByRole("link", { name: "Providers", exact: true }).click();
  await expect(page).toHaveURL(/section=providers/);
  await subTabs.getByRole("link", { name: "Passwords", exact: true }).click();
  await expect(page).toHaveURL(/section=passwords/);
  expect(await page.evaluate(() => (window as unknown as Counted).viewTransitions)).toBeGreaterThan(
    0,
  );

  await page.goto("/admin/settings?tab=authentication&provider=new");
  await expect(subTabs.getByRole("link", { name: "Providers", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
});
