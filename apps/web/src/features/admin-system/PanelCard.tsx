import type { LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { Panel } from "@/components/ui/Panel";
import type { Level, Panel as PanelResult } from "@/server/domains/operations/models/system-status";

/**
 * One panel of the System page (202): its heading, and either its figures or, when the server
 * couldn't read it, why in a stable word (the log has the reason). The other panels still show.
 */
export const PanelCard = <T, L extends string>({
  id,
  title,
  icon: Icon,
  result,
  titleAside,
  children,
}: {
  id: string;
  title: string;
  icon: LucideIcon;
  result: PanelResult<T, L>;
  /** A helper beside the heading. */
  titleAside?: ReactNode;
  children: (data: T, levels: Record<L, Level>) => ReactNode;
}) => {
  const t = useTranslations("adminSystem");
  return (
    <Panel padding="lg" className="h-full min-w-0">
      <section aria-labelledby={`system-${id}`} className="grid h-full content-start gap-4">
        <div className="flex items-center gap-3 border-b border-hairline pb-3">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-panel border border-hairline bg-canvas text-accent"
          >
            <Icon className="size-5" />
          </span>
          <h2 id={`system-${id}`} className="text-base font-semibold text-fg">
            {title}
          </h2>
          {titleAside}
        </div>
        {result.ok ? (
          children(result.data, result.levels)
        ) : (
          <p role="status" className="text-sm text-muted">
            <span className="font-medium text-fg">{t("couldNotRead")}</span>
            {" · "}
            {t(`failure.${result.code}`)}
          </p>
        )}
      </section>
    </Panel>
  );
};

/** A figure's mark when it isn't fine: amber or red, and always words, never colour alone. */
export const LevelBadge = ({ level }: { level: Level | undefined }) => {
  const t = useTranslations("adminSystem");
  if (!level || level === "ok") return null;
  return <Badge tone={level}>{t(`level.${level}`)}</Badge>;
};

/** A boxed figure inside a panel: a label, its value, and a bar for the share it is of a whole. */
export const Well = ({ children }: { children: ReactNode }) => (
  <div className="grid gap-2 rounded-panel border border-hairline bg-canvas p-4">{children}</div>
);

export const Rows = ({ children }: { children: ReactNode }) => (
  <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">{children}</dl>
);

export const Row = ({
  label,
  level,
  help,
  children,
}: {
  label: string;
  level?: Level;
  help?: ReactNode;
  children: ReactNode;
}) => (
  <>
    <dt className="flex items-center gap-1 text-muted">
      {label}
      {help}
    </dt>
    <dd className="flex min-w-0 flex-wrap items-center gap-2 break-words [overflow-wrap:anywhere] text-fg">
      {children}
      <LevelBadge level={level} />
    </dd>
  </>
);
