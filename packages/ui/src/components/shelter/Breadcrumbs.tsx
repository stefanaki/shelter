// The places on the way to where the person is in a page, as links (docs/ui.md §6). More
// than three fold the middle ones into a menu, so the line stays short.
import { Fragment } from "react";
import { usePageRoute } from "../../hooks";
import { useSdkT } from "../../i18n";
import { cn } from "../../lib/utils";
import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../ui/breadcrumb";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { FOCUS_RING } from "./focus";

/** A place in the page: its name and its `PageRoute` path. */
export interface Crumb {
  label: string;
  path: string[];
}

const UNFOLDED = 3;

/** The last crumb is the current place. */
export function Breadcrumbs({ crumbs }: { crumbs: readonly Crumb[] }) {
  const t = useSdkT();
  const route = usePageRoute();
  if (crumbs.length === 0) return null;
  const last = crumbs[crumbs.length - 1]!;
  const before = crumbs.slice(0, -1);
  const folded = crumbs.length > UNFOLDED ? before.slice(1) : [];
  const shown = folded.length > 0 ? before.slice(0, 1) : before;
  return (
    <Breadcrumb aria-label={t("nav.crumbs")}>
      <BreadcrumbList>
        {shown.map((c) => (
          <Fragment key={c.path.join("/")}>
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbLink
                href={route.href(c.path)}
                className={cn("truncate rounded-sm", FOCUS_RING)}
              >
                {c.label}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </Fragment>
        ))}
        {folded.length > 0 && (
          <>
            <BreadcrumbItem>
              <DropdownMenu>
                <DropdownMenuTrigger
                  className={cn("rounded-sm", FOCUS_RING)}
                  aria-label={t("nav.folded")}
                >
                  <BreadcrumbEllipsis className="size-6" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {folded.map((c) => (
                    <DropdownMenuItem key={c.path.join("/")} asChild>
                      <a href={route.href(c.path)}>{c.label}</a>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </>
        )}
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="truncate">{last.label}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}
