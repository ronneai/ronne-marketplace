import { type Browser, expect, type Page, test } from "@playwright/test";
import { createDb } from "../src/server/db/create-db";
import { MAIL_KEYS, setupFingerprint } from "../src/server/domains/mail/models/mail-settings";
import { recordMailStatus, storedMailSetup } from "../src/server/domains/mail/services/mail-setup";
import { type FakeSmtp, startFakeSmtp } from "../src/server/domains/mail/testing/smtp-fake";
import { kyselySettingsRepository } from "../src/server/domains/settings/repositories/kysely-settings-repository";
import type { Instance } from "./harness";
import { E2E_PASSWORD, E2E_USERS } from "./users";

// Feature 197: a person changes their own email with a code read from a fake mail server.
const instance: Instance = JSON.parse(process.env.RONNE_E2E_INSTANCE ?? "{}").main;

/** Email through the fake server, as root would set it. */
const SETTINGS: Record<string, string> = {
  [MAIL_KEYS.transport]: "smtp",
  [MAIL_KEYS.fromAddress]: "marketplace@acme.com",
  [MAIL_KEYS.replyTo]: "it-help@acme.com",
  [MAIL_KEYS.contact]: "it-help@acme.com",
  [MAIL_KEYS.smtpHost]: "127.0.0.1",
  [MAIL_KEYS.smtpPort]: instance.env.RONNE_E2E_SMTP_PORT ?? "",
  [MAIL_KEYS.smtpTls]: "none",
};
const NEW_EMAIL = "email-changed@e2e.test";

const withSettings = async (
  work: (
    repo: ReturnType<typeof kyselySettingsRepository>,
    db: ReturnType<typeof createDb>["db"],
  ) => Promise<void>,
) => {
  const { db, dialect } = createDb(instance.env.DATABASE_URL ?? "");
  try {
    await work(kyselySettingsRepository(db, dialect), db);
  } finally {
    await db.destroy();
  }
};

let smtp: FakeSmtp;

test.beforeAll(async () => {
  smtp = await startFakeSmtp({ mode: "plain", port: Number(instance.env.RONNE_E2E_SMTP_PORT) });
  await withSettings(async (repo) => {
    for (const [key, value] of Object.entries(SETTINGS))
      await repo.set(key, value, null, new Date());
    // As if root's test email had gone through (189): a change needs email that works.
    const setup = await storedMailSetup(repo);
    await recordMailStatus(
      repo,
      { status: "working", at: new Date().toISOString(), setup: setupFingerprint(setup) },
      new Date(),
    );
  });
});

test.afterAll(async () => {
  // Back to an instance without email, for the files after this one.
  await withSettings(async (_repo, db) => {
    await db
      .deleteFrom("instance_settings")
      .where("key", "in", [...Object.keys(SETTINGS), MAIL_KEYS.lastStatus])
      .execute();
  });
  await smtp?.close();
});

const signIn = async (page: Page, email: string) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);
};

const signedInElsewhere = async (browser: Browser, email: string) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email);
  return { context, page };
};

const mailTo = (address: string, text: string) =>
  smtp.received.filter((m) => m.to.includes(address) && m.data.includes(text));

test("a person changes their email with a code sent to the new address (197)", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const email = E2E_USERS.emailChange;
  const elsewhere = await signedInElsewhere(browser, email);
  try {
    await signIn(page, email);
    await page.goto("/account/email");
    await expect(page.getByRole("definition")).toHaveText(email);
    await page.getByLabel("New email").fill(NEW_EMAIL);
    await page.getByLabel("Your password").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "Send a code" }).click();
    await expect(page.getByText(`Check ${NEW_EMAIL}`)).toBeVisible();

    await expect
      .poll(() => mailTo(NEW_EMAIL, "Your code to make this").length, { timeout: 20_000 })
      .toBe(1);
    const code = /\bis (\d{6})\b/.exec(mailTo(NEW_EMAIL, "Your code").at(-1)?.data ?? "")?.[1];
    expect(code).toMatch(/^\d{6}$/);
    await page.getByRole("textbox").first().click();
    // The sixth digit sends the form (157).
    await page.keyboard.type(code ?? "");

    await expect(page.getByText("Email changed.")).toBeVisible();
    await expect(page.getByRole("definition")).toHaveText(NEW_EMAIL);
    // The old address is told, with the new one masked; the new one gets a confirmation.
    await expect
      .poll(() => mailTo(email, "was changed to e***@e2e.test").length, { timeout: 20_000 })
      .toBe(1);
    expect(mailTo(email, NEW_EMAIL)).toEqual([]);
    await expect
      .poll(() => mailTo(NEW_EMAIL, "is now the email of your account").length, {
        timeout: 20_000,
      })
      .toBe(1);
    // The other browser's session ended; this one stays.
    await elsewhere.page.goto("/account/email");
    await expect(elsewhere.page).toHaveURL(/\/sign-in/);
    await page.reload();
    await expect(page).toHaveURL(/\/account\/email$/);
  } finally {
    await elsewhere.context.close();
  }
});
