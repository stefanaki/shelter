// The frame on phones and desktops (docs/ui.md §8.1): the sidebar's icon rail from `md`, the
// tab bar below it, the header, and the main column as the one scroll region.
import { Badge } from "@shelter/sdk/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@shelter/sdk/ui/sheet";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@shelter/sdk/ui/sidebar";
import { ScrollRegion } from "@shelter/sdk";
import { HouseIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { useState, type ReactNode, type Ref } from "react";
import { useHub } from "../core/hub";
import { ConnectionBanner } from "../host/Connection";
import { NavIcon } from "../host/PageIcon";
import type { Nav, NavItem } from "./nav";

export function Frame({
  nav,
  title,
  actions,
  center,
  aside,
  footer,
  scroll = true,
  mainRef,
  children,
}: {
  nav: Nav;
  title: ReactNode;
  /** IconButtons for the view. */
  actions?: ReactNode;
  /** In the header's middle, from `md`: the mini-player. */
  center?: ReactNode;
  /** Beside the main column, from `md`: the dashboard's catalog while editing. */
  aside?: ReactNode;
  /** Above the tab bar: the mini-player. */
  footer?: ReactNode;
  /** False for a view that fills the column and scrolls its own parts (the chat). */
  scroll?: boolean;
  /** The main column's scroll region, whose position the shell keeps per entry. */
  mainRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  const t = useHub((s) => s.t);
  return (
    // Not `h-screen`: on phones `100vh` ignores the browser's toolbars and hides the tab bar.
    <SidebarProvider
      defaultOpen={false}
      className="h-dvh min-h-0 overflow-hidden bg-background"
    >
      <AppSidebar nav={nav} />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* The two sides grow alike, so `center` sits in the middle while the actions fit. */}
        <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-sidebar px-4">
          <div className="flex min-w-0 flex-1 basis-0 items-center gap-2">
            <SidebarTrigger
              className="hidden md:inline-flex"
              aria-label={t("nav.toggle")}
            />
            <h1 className="min-w-0 truncate text-base font-semibold">
              {title}
            </h1>
          </div>
          {center}
          <div className="flex flex-1 basis-0 items-center justify-end gap-1">
            {actions}
          </div>
        </header>
        <ConnectionBanner />
        <div className="flex min-h-0 flex-1">
          <main className="flex min-w-0 flex-1 flex-col">
            {scroll ? (
              <ScrollRegion ref={mainRef} className="flex-1" data-scroll="main">
                {children}
              </ScrollRegion>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">{children}</div>
            )}
          </main>
          {aside}
        </div>
        {footer}
        <TabBar nav={nav} />
      </div>
    </SidebarProvider>
  );
}

function AppSidebar({ nav }: { nav: Nav }) {
  const t = useHub((s) => s.t);
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg" tooltip={t("app.name")}>
              <a href={nav.main[0]?.href}>
                {/* The brand tile (apps/web/public/brand.svg), as wide as the icon rail's buttons. */}
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <HouseIcon weight="fill" className="h-4 w-4" aria-hidden />
                </span>
                <span className="font-semibold">{t("app.name")}</span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label={t("nav.label")} className="flex flex-col">
          <SidebarGroup>
            <SidebarMenu>{nav.main.map(railItem)}</SidebarMenu>
          </SidebarGroup>
          {nav.pages.length > 0 && (
            <SidebarGroup>
              {/* Hidden in the icon rail, it slides over the item above: it must not take its clicks. */}
              <SidebarGroupLabel className="group-data-[collapsible=icon]:pointer-events-none">
                {t("nav.pages")}
              </SidebarGroupLabel>
              <SidebarMenu>{nav.pages.map(railItem)}</SidebarMenu>
            </SidebarGroup>
          )}
          {nav.settings && (
            <SidebarGroup>
              <SidebarMenu>{railItem(nav.settings)}</SidebarMenu>
            </SidebarGroup>
          )}
        </nav>
      </SidebarContent>
      <SidebarFooter />
    </Sidebar>
  );
}

function railItem(item: NavItem) {
  return (
    <SidebarMenuItem key={item.id}>
      <SidebarMenuButton asChild isActive={item.active} tooltip={item.label}>
        <a href={item.href} aria-current={item.active ? "page" : undefined}>
          <NavIcon icon={item.icon} active={item.active} />
          <span>{item.label}</span>
        </a>
      </SidebarMenuButton>
      {item.badge ? (
        <SidebarMenuBadge aria-label={String(item.badge)}>
          {item.badge}
        </SidebarMenuBadge>
      ) : null}
    </SidebarMenuItem>
  );
}

const TAB =
  "flex min-w-0 flex-col items-center gap-1 py-2 text-xs text-muted-foreground data-[active=true]:text-foreground [&_svg]:h-5 [&_svg]:w-5";

function TabBar({ nav }: { nav: Nav }) {
  const t = useHub((s) => s.t);
  return (
    <nav
      aria-label={t("nav.label")}
      className="grid shrink-0 auto-cols-fr grid-flow-col border-t bg-sidebar md:hidden"
    >
      {nav.main.map((item) => (
        <Tab key={item.id} item={item} />
      ))}
      {nav.pages.length > 0 && <PagesTab pages={nav.pages} />}
      {nav.settings && <Tab item={nav.settings} />}
    </nav>
  );
}

function Tab({ item }: { item: NavItem }) {
  return (
    <a
      href={item.href}
      className={TAB}
      data-active={item.active}
      aria-current={item.active ? "page" : undefined}
    >
      <span className="relative">
        <NavIcon icon={item.icon} active={item.active} />
        {item.badge ? (
          <Badge
            className="absolute -right-3 -top-2 h-4 px-1 text-xs"
            aria-label={String(item.badge)}
          >
            {item.badge}
          </Badge>
        ) : null}
      </span>
      <span className="max-w-full truncate">{item.label}</span>
    </a>
  );
}

/** The phone's Pages tab: a Sheet listing the pages. */
function PagesTab({ pages }: { pages: NavItem[] }) {
  const t = useHub((s) => s.t);
  const [open, setOpen] = useState(false);
  const active = pages.some((p) => p.active);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger className={TAB} data-active={active}>
        <SquaresFourIcon weight={active ? "fill" : "regular"} aria-hidden />
        <span>{t("nav.pages")}</span>
      </SheetTrigger>
      <SheetContent side="bottom">
        <SheetHeader>
          <SheetTitle>{t("nav.pages")}</SheetTitle>
        </SheetHeader>
        <ul className="flex flex-col py-2">
          {pages.map((p) => (
            <li key={p.id}>
              <a
                href={p.href}
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 rounded-md px-2 py-3 text-sm hover:bg-accent data-[active=true]:bg-accent [&_svg]:h-4 [&_svg]:w-4"
                data-active={p.active}
              >
                <NavIcon icon={p.icon} />
                <span className="truncate">{p.label}</span>
              </a>
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
