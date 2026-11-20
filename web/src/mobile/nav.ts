// What the frame's navigation lists (docs/ui.md §8.1): Home, Chat (owner), the pages this
// client sees, Settings (owner, with the pending pairings).
import type { PageOut } from "@shelter/sdk";
import { House, MessageSquare, Settings, type LucideIcon } from "lucide-react";
import { useMemo } from "react";
import { useHub } from "../core/hub";
import { href, type Route } from "../core/router";
import { text } from "../core/view";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  /** A lucide icon, or a page's icon name for DynamicIcon. */
  icon: LucideIcon | string | null;
  active: boolean;
  badge?: number;
}

export interface Nav {
  /** Home and Chat: the tab bar's first tabs and the rail's top. */
  main: NavItem[];
  pages: NavItem[];
  settings: NavItem | null;
}

export function useNav(route: Route): Nav {
  const t = useHub((s) => s.t);
  const owner = useHub((s) => s.client?.role === "owner");
  const pending = useHub((s) => s.pending?.length ?? 0);
  const pages = useHub((s) => s.pages);
  const locale = useHub((s) => s.locale);
  return useMemo(() => {
    const main: NavItem[] = [
      { id: "home", label: t("nav.home"), href: href({ name: "home" }), icon: House, active: route.name === "home" },
    ];
    if (owner)
      main.push({ id: "chat", label: t("nav.chat"), href: href({ name: "chat" }), icon: MessageSquare, active: route.name === "chat" });
    const pageItems = pages.map((p: PageOut) => ({
      id: p.id,
      label: text(p.title, locale),
      href: href({ name: "page", id: p.id, path: [] }),
      icon: p.icon,
      active: route.name === "page" && route.id === p.id,
    }));
    const settings: NavItem | null = owner
      ? {
          id: "settings",
          label: t("nav.settings"),
          href: href({ name: "settings" }),
          icon: Settings,
          active: route.name === "settings" || route.name === "conversation",
          badge: pending > 0 ? pending : undefined,
        }
      : null;
    return { main, pages: pageItems, settings };
  }, [t, owner, pending, pages, locale, route]);
}
