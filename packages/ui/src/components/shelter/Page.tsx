import { ArrowLeftIcon } from "@phosphor-icons/react";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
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

/** The level a `Section`'s heading takes where it is: 2 under the shell's `h1` (the view's
 * title), one more under a `PageHeader`'s title, a dialog's title or another section's. */
export const HeadingLevel = createContext(2);

/** Tells the page its `PageHeader` is there, so its sections head under the title. */
const PageHeaded = createContext<(headed: boolean) => void>(() => undefined);

/** The page container: one of the three widths, with the page's padding. Every page names
 * its width; there is no default. */
export function Page({
  width,
  children,
}: {
  width: PageWidth;
  children?: ReactNode;
}) {
  const [headed, setHeaded] = useState(false);
  return (
    <div
      data-page-width={width}
      className={cn(
        "mx-auto flex w-full min-w-0 flex-col gap-4 p-4 md:p-6",
        PAGE_WIDTH[width],
      )}
    >
      <PageHeaded.Provider value={setHeaded}>
        <HeadingLevel.Provider value={headed ? 3 : 2}>
          {children}
        </HeadingLevel.Provider>
      </PageHeaded.Provider>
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

/** The page's title and its actions; for a sub-view, its breadcrumbs and Back. Its title is
 * an `h2`: the shell's header holds the view's `h1`. */
export function PageHeader({
  title,
  description,
  actions,
  crumbs,
  back,
}: PageHeaderProps) {
  const t = useSdkT();
  const route = usePageRoute();
  const headed = useContext(PageHeaded);
  // Before the first paint, so the page's sections never show a level they then leave.
  useLayoutEffect(() => {
    headed(true);
    return () => headed(false);
  }, [headed]);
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
            <h2 className="truncate text-xl font-semibold">{title}</h2>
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

/** The heading element for `level`, held between h2 (under the shell's h1) and h6. */
export function headingFor(level: number): "h2" | "h3" | "h4" | "h5" | "h6" {
  if (level <= 2) return "h2";
  if (level === 3) return "h3";
  if (level === 4) return "h4";
  if (level === 5) return "h5";
  return "h6";
}

/** A titled part of a page or a detail view, its heading a level under the one it is in
 * (`HeadingLevel`). */
export function Section({
  title,
  actions,
  children,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const level = useContext(HeadingLevel);
  const Heading = headingFor(level);
  return (
    <section className="flex min-w-0 flex-col gap-3">
      {title || actions ? (
        <div className="flex min-w-0 items-center justify-between gap-2">
          {title ? (
            <Heading className="truncate text-base font-medium">
              {title}
            </Heading>
          ) : (
            <span />
          )}
          {actions}
        </div>
      ) : null}
      <HeadingLevel.Provider value={level + 1}>
        {children}
      </HeadingLevel.Provider>
    </section>
  );
}
