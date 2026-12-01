import { test } from "@playwright/test";
import { mobileUser } from "./mobile";
import { socialFlow } from "./social";

// Feature 192 end to end on phones and a tablet: each project's own root, member and provider.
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
    root: mobileUser(testInfo, "socialRoot"),
    member: mobileUser(testInfo, "socialMember"),
    suffix: `${testInfo.project.name}${testInfo.retry ? `-r${testInfo.retry}` : ""}`,
  });
});
