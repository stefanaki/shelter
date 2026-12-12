import { ArrowLeftIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { usePageRoute } from "../../hooks";
import { useSdkT } from "../../i18n";
import { cn } from "../../lib/utils";
import { Breadcrumbs, type Crumb } from "./Breadcrumbs";
import { IconButton } from "./IconButton";

/** A page's width (U25): `prose` for forms and editors, `content` for lists, tables and ops
 * pages, `full` for media, the dashboard and maps. */
export type PageWidth = "prose" | "content" | "full";

/** The max width of each, for a view that keeps to a page's width without being one (the
 * chat's column). */
export const PAGE_WIDTH: Record<PageWidth, string> = {
  prose: "max-w-2xl",
  content: "max-w-7xl",
  full: "max-w-none",
};

/** The page container: one of the three widths, with the page's padding. Every page names
 * its width; there is no default. */
export function Page({
  width,
  children,
}: {
  width: PageWidth;
  children?: ReactNode;
}) {
  return (
    <div
      data-page-width={width}
      className={cn(
        "mx-auto flex w-full min-w-0 flex-col gap-4 p-4 md:p-6",
        PAGE_WIDTH[width],
      )}
    >
      {children}
    </div>
  );
}

interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** IconButtons. */
  actions?: ReactNode;
  /** A sub-view's places on the way to it, above the title (`Breadcrumbs`). */
  crumbs?: readonly Crumb[];
  /** A sub-view's Back button, before the title: `PageRoute.back(back)`. */
  back?: string[];
}

/** The page's title and its actions; for a sub-view, its breadcrumbs and Back. */
export function PageHeader({
  title,
  description,
  actions,
  crumbs,
  back,
}: PageHeaderProps) {
  const t = useSdkT();
  const route = usePageRoute();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {crumbs ? <Breadcrumbs crumbs={crumbs} /> : null}
      <div className="flex min-w-0 items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            {back ? (
              <IconButton
                icon={ArrowLeftIcon}
                label={t("action.back")}
                className="-ml-2 shrink-0"
                onClick={() => route.back(back)}
              />
            ) : null}
            <h1 className="truncate text-xl font-semibold">{title}</h1>
          </div>
          {description ? (
            <p className="text-sm text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        ) : null}
      </div>
    </div>
  );
}

/** A titled part of a page or a detail view. */
export function Section({
  title,
  actions,
  children,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      {title || actions ? (
        <div className="flex min-w-0 items-center justify-between gap-2">
          {title ? (
            <h2 className="truncate text-base font-medium">{title}</h2>
          ) : (
            <span />
          )}
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}
