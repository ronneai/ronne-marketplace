import Link from "next/link";
import { useTranslations } from "next-intl";
import { workspacePath } from "@/features/admin-workspaces/list";

const LINK = "hover:text-fg hover:underline";

/**
 * The way back from one scope's items (208): Workspaces / <workspace> / @<scope>, shown when the
 * catalogue is filtered to a workspace the reader sees and one of its scopes, as a scope's link on
 * the workspace's page opens it.
 */
export const ScopeCrumbs = ({ workspace, scope }: { workspace: string; scope: string }) => {
  const t = useTranslations("item.breadcrumb");
  const words = useTranslations("workspaces.page");
  return (
    <nav aria-label={t("label")} className="pb-3 text-xs text-muted">
      <Link href="/workspaces" className={LINK}>
        {words("list")}
      </Link>{" "}
      /{" "}
      <Link href={workspacePath(workspace)} className={`font-mono ${LINK}`}>
        {workspace}
      </Link>{" "}
      / <span className="font-mono text-fg">@{scope}</span>
    </nav>
  );
};
