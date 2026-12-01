import { type Browser, expect, type Page } from "@playwright/test";
import {
  type FakeOidc,
  startFakeOidc,
} from "../src/server/domains/identity/testing/fake-oidc-server";
import { totpCode } from "../src/server/domains/identity/testing/totp";
import { E2E_PASSWORD } from "./users";

/**
 * Feature 192 end to end, with the fake OpenID Connect provider playing the Google preset: root adds
 * it from its card and turns it on; a new person signs up through its brand button; an existing
 * account with the same address is refused (a provider under another issuer than Google's own is the
 * authority for no address); that person links Google on Account › Sign-in methods after their
 * password and two-factor code, then signs in through the link, with their code. One test, in
 * order. Linking by `hd` needs Google's real issuer, so it's covered by the db and unit tests.
 */
const signInWithPassword = async (page: Page, email: string) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  // Exactly: Google's own button, on while this flow runs, says "Sign in with Google".
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);
};

const signedOut = async (browser: Browser, baseURL: string | undefined) => {
  const context = await browser.newContext({ baseURL });
  return { context, page: await context.newPage() };
};

/** This provider's brand button (other projects may have their own Google on the instance). */
const googleButton = (page: Page, id: string) =>
  page.locator(`form:has(input[name="provider"][value="${id}"]) button[data-brand="google"]`);

const code = (key: string, step: number) => totpCode(`otpauth://totp/x?secret=${key}`, { step });

export const socialFlow = async ({
  page,
  browser,
  baseURL,
  root,
  member,
  suffix,
}: {
  page: Page;
  browser: Browser;
  baseURL: string | undefined;
  root: string;
  member: string;
  suffix: string;
}) => {
  const ID = `e2e-google-${suffix}`.slice(0, 32);
  const NAME = `Google ${suffix}`;
  const ANN = `ann-social@${suffix}.e2e.test`;
  const fake: FakeOidc = await startFakeOidc({
    user: { sub: `sub-ann-${suffix}`, email: ANN, emailVerified: true, name: "Ann Social" },
  });
  let turnOff = false;
  try {
    await signInWithPassword(page, root);

    // From Google's card: its mark, its steps; the issuer pointed at the fake provider.
    await page.goto("/admin/settings?tab=authentication&section=providers");
    await page.getByRole("link", { name: "Add provider" }).click();
    const card = page.locator('a[href*="preset=google-account"]');
    await expect(card.locator("svg")).toBeVisible();
    await card.click();
    await expect(page.getByText("Publish the consent screen")).toBeVisible();
    await page.getByLabel("Provider id").fill(ID);
    await page.getByLabel("Display name").fill(NAME);
    await page.getByLabel("Issuer URL").fill(fake.issuer);
    await page.getByLabel("Client ID").fill(fake.clientId);
    await page.getByLabel("Client secret").fill(fake.clientSecret);
    await page.getByRole("radio", { name: "Any domain" }).check();
    // A social provider links by email only for its own addresses: the box is off and says why.
    await expect(page.getByRole("checkbox", { name: /Link existing accounts/ })).toBeDisabled();
    await page.getByRole("button", { name: "Add provider" }).click();
    await expect(page).toHaveURL(new RegExp(`provider=${ID}$`));
    // Its Edit page keeps Authentication's sub-tabs, Providers current (192).
    await expect(
      page
        .getByRole("navigation", { name: "Authentication", exact: true })
        .getByRole("link", { name: "Providers", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await page.getByRole("button", { name: "Test connection" }).click();
    await expect(page.getByText("The connection works.")).toBeVisible();
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Test sign-in" }).click(),
    ]);
    await expect(popup.getByText("Your Test sign-in passed.")).toBeVisible();
    await popup.close();
    // The page from before the test: open it again to turn the provider on.
    await page.goto(`/admin/settings?tab=authentication&provider=${ID}`);
    await page.getByRole("button", { name: "Turn on", exact: true }).click();
    turnOff = true;
    await expect(page.getByRole("button", { name: "Turn off", exact: true })).toBeVisible();

    // A new person through the brand button: created, signed in.
    const ann = await signedOut(browser, baseURL);
    await ann.page.goto("/sign-in?next=/catalogue");
    await expect(googleButton(ann.page, ID)).toHaveText("Sign in with Google");
    await googleButton(ann.page, ID).click();
    await expect(ann.page).toHaveURL((url) => url.pathname === "/catalogue");
    await ann.context.close();

    // An existing account with that address: not Google's to claim, so refused.
    fake.user = { sub: `sub-member-${suffix}`, email: member, emailVerified: true, name: "M" };
    const refused = await signedOut(browser, baseURL);
    await refused.page.goto("/sign-in");
    await googleButton(refused.page, ID).click();
    await expect(refused.page).toHaveURL(/\/sign-in\?error=link_first/);
    await expect(refused.page.getByText("An account already uses this address.")).toBeVisible();
    await refused.context.close();

    // That person turns two-factor on, then links Google from Account › Sign-in methods.
    const own = await signedOut(browser, baseURL);
    await signInWithPassword(own.page, member);
    await own.page.goto("/account/security");
    await own.page.getByLabel("Your password").fill(E2E_PASSWORD);
    await own.page.getByRole("button", { name: "Set up two-factor" }).click();
    const key = (await own.page.locator("code").first().innerText()).replace(/\s+/g, "");
    // Each code is accepted once: the sign-in below takes one neither of these used.
    const spent = [code(key, 0)];
    await own.page.getByLabel("Code from the app").fill(spent[0] ?? "");
    await own.page.getByRole("button", { name: "Turn on" }).click();
    await own.page.getByRole("button", { name: "I've saved them" }).click();
    // On, and the page done with it, before going on (WebKit would race its navigation).
    await expect(own.page.getByText("10 backup codes left.")).toBeVisible();
    await own.page.goto("/account/sign-in-methods");
    const linkForm = own.page.locator(`form:has(input[name="provider"][value="${ID}"])`);
    await linkForm.getByLabel("Your password").fill(E2E_PASSWORD);
    spent.push(code(key, 1));
    await linkForm.getByLabel("Two-factor code").fill(spent[1] ?? "");
    // Whatever email it uses at the provider.
    fake.user = {
      sub: `sub-member-${suffix}`,
      email: `elsewhere@${suffix}.e2e.test`,
      emailVerified: true,
    };
    await linkForm.getByRole("button", { name: `Link ${NAME}` }).click();
    await expect(own.page).toHaveURL(new RegExp(`/account/sign-in-methods\\?linked=${ID}`));
    await expect(own.page.getByText(`${NAME} is linked: you can sign in with it.`)).toBeVisible();
    await own.context.close();

    // Through the link from now on, and with their two-factor code (192's decision 4).
    const back = await signedOut(browser, baseURL);
    await back.page.goto("/sign-in");
    await googleButton(back.page, ID).click();
    await expect(back.page).toHaveURL(/\/sign-in\/two-factor/);
    // The first of the six boxes, which exist only once the page is live: before that a plain field
    // has the same label, and a code typed there is lost when the boxes replace it (slow WebKit).
    await back.page
      .getByLabel("Code from your authenticator app: digit 1 of 6")
      .fill([-1, 0, 1].map((step) => code(key, step)).find((c) => !spent.includes(c)) ?? "");
    await expect(back.page).not.toHaveURL(/\/sign-in/);
    await back.page.goto("/account/sign-in-methods");
    await expect(back.page.getByText(NAME, { exact: true })).toBeVisible();
    await back.context.close();
  } finally {
    // Off again, so no later test on the shared instance meets this provider.
    if (turnOff) {
      await page.goto(`/admin/settings?tab=authentication&provider=${ID}`);
      await page.getByRole("button", { name: "Turn off", exact: true }).click();
      await expect(page.getByRole("button", { name: "Turn on", exact: true })).toBeVisible();
    }
    await fake.close();
  }
};
