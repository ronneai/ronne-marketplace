import { test } from "@playwright/test";
import { socialFlow } from "./social";
import { E2E_USERS } from "./users";

// Feature 192 end to end on a desktop (the flow is in social.ts; social.mobile.e2e.ts on phones).
test("Google from its card, a new account, a refusal, and a link with two-factor", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(150_000);
  await socialFlow({
    page,
    browser,
    baseURL,
    root: E2E_USERS.socialRoot,
    member: E2E_USERS.socialMember,
    suffix: `desktop${testInfo.retry ? `-r${testInfo.retry}` : ""}`,
  });
});
