import { expect, type Page, type TestInfo } from "@playwright/test";
import { E2E_PASSWORD, E2E_USERS } from "./users";

/** The phone and tablet projects (feature 065), each with its own users. */
const PROJECT_USERS = {
  phone: {
    languages: "phoneLanguages",
    member: "phoneMember",
    moderator: "phoneModerator",
    root: "phoneRoot",
    problems: "phoneProblems",
    versionPin: "phoneVersionPin",
    together: "phoneTogether",
    togetherModerator: "phoneTogetherModerator",
    joinAsker: "phoneJoinAsker",
    joinModerator: "phoneJoinModerator",
    twoFactor: "phoneTwoFactor",
    device: "phoneDevice",
    deviceTwoFactor: "phoneDeviceTwoFactor",
    ssoMember: "phoneSsoMember",
    ssoRoot: "phoneSsoRoot",
    socialRoot: "phoneSocialRoot",
    socialMember: "phoneSocialMember",
    noticeRoot: "phoneNoticeRoot",
    scanRoot: "phoneScanRoot",
    pinsAdmin: "phonePinsAdmin",
    starter: "phoneStarter",
    starterFlow: "phoneStarterFlow",
    feedback: "phoneFeedback",
    mustChange: "phoneMustChange",
    overrideRoot: "phoneOverrideRoot",
  },
  "phone-webkit": {
    languages: "phoneWebkitLanguages",
    member: "phoneWebkitMember",
    moderator: "phoneWebkitModerator",
    root: "phoneWebkitRoot",
    problems: "phoneWebkitProblems",
    versionPin: "phoneWebkitVersionPin",
    together: "phoneWebkitTogether",
    togetherModerator: "phoneWebkitTogetherModerator",
    joinAsker: "phoneWebkitJoinAsker",
    joinModerator: "phoneWebkitJoinModerator",
    twoFactor: "phoneWebkitTwoFactor",
    device: "phoneWebkitDevice",
    deviceTwoFactor: "phoneWebkitDeviceTwoFactor",
    ssoMember: "phoneWebkitSsoMember",
    ssoRoot: "phoneWebkitSsoRoot",
    socialRoot: "phoneWebkitSocialRoot",
    socialMember: "phoneWebkitSocialMember",
    noticeRoot: "phoneWebkitNoticeRoot",
    scanRoot: "phoneWebkitScanRoot",
    pinsAdmin: "phoneWebkitPinsAdmin",
    starter: "phoneWebkitStarter",
    starterFlow: "phoneWebkitStarterFlow",
    feedback: "phoneWebkitFeedback",
    mustChange: "phoneWebkitMustChange",
    overrideRoot: "phoneWebkitOverrideRoot",
  },
  tablet: {
    languages: "tabletLanguages",
    member: "tabletMember",
    moderator: "tabletModerator",
    root: "tabletRoot",
    problems: "tabletProblems",
    versionPin: "tabletVersionPin",
    together: "tabletTogether",
    togetherModerator: "tabletTogetherModerator",
    joinAsker: "tabletJoinAsker",
    joinModerator: "tabletJoinModerator",
    twoFactor: "tabletTwoFactor",
    device: "tabletDevice",
    deviceTwoFactor: "tabletDeviceTwoFactor",
    ssoMember: "tabletSsoMember",
    ssoRoot: "tabletSsoRoot",
    socialRoot: "tabletSocialRoot",
    socialMember: "tabletSocialMember",
    noticeRoot: "tabletNoticeRoot",
    scanRoot: "tabletScanRoot",
    pinsAdmin: "tabletPinsAdmin",
    starter: "tabletStarter",
    starterFlow: "tabletStarterFlow",
    feedback: "tabletFeedback",
    mustChange: "tabletMustChange",
    overrideRoot: "tabletOverrideRoot",
  },
} as const satisfies Record<string, Record<string, keyof typeof E2E_USERS>>;

export type MobileRole = keyof (typeof PROJECT_USERS)["phone"];

/** The email of this project's user for a role. */
export const mobileUser = (testInfo: TestInfo, role: MobileRole): string => {
  const users = PROJECT_USERS[testInfo.project.name as keyof typeof PROJECT_USERS];
  if (!users) throw new Error(`${testInfo.project.name} isn't a phone or tablet project`);
  return E2E_USERS[users[role]];
};

/** Signs in through the form, as a person on a phone would. */
export const signIn = async (page: Page, email: string) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);
};
