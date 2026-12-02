import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell/AppShell";
import { signOutFromMenu } from "@/features/account/actions";
import { DismissibleNotice } from "@/features/notice/DismissibleNotice";
import { visibleNotice } from "@/features/notice/visible-notice";
import { updateAvailable } from "@/server/domains/settings/actions/settings";
import { requestHeaders } from "@/server/http/request-headers";
import { version } from "../../../package.json";
import { loadShell } from "./shell";

/**
 * Pages inside the app frame (feature 032). Every page here needs a signed-in user (feature 006),
 * which `loadShell` checks.
 */
const AppLayout = async ({ children }: { children: ReactNode }) => {
  const {
    user,
    theme,
    navCounts,
    navShown,
    unread,
    systemLink,
    workspaces,
    folded,
    closedGroups,
    current,
  } = await loadShell();
  const notice = await visibleNotice();
  const newer = await updateAvailable(await requestHeaders());
  return (
    <AppShell
      user={user}
      theme={theme}
      signOutAction={signOutFromMenu}
      navCounts={navCounts}
      navShown={navShown}
      unread={unread}
      systemLink={systemLink}
      workspaces={workspaces}
      current={current}
      folded={folded}
      closedGroups={closedGroups}
      version={version}
      updateAvailable={newer}
      notice={notice ? <DismissibleNotice notice={notice} /> : null}
    >
      {children}
    </AppShell>
  );
};

export default AppLayout;
