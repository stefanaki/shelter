// What the frame's navigation lists (docs/ui.md §8.1): Home, Chat (owner, while an agent
// connection runs), the pages this client sees, Settings (owner, with the pending pairings).
// The system map (owner) is no rail item: the palette and the settings header lead to it.
import type { IconType } from "@shelter/sdk";
import {
  ChatCircleIcon,
  GearSixIcon,
  GraphIcon,
  HouseIcon,
} from "@phosphor-icons/react";
import { useMemo } from "react";
import { agentConnection } from "../core/agent";
import { useHub } from "../core/hub";
import { href, type Route } from "../core/router";
import { pageTitle } from "../core/view";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  /** An icon, or a page's icon name (`PageIcon`). */
  icon: IconType | string | null;
  active: boolean;
  badge?: number;
}

export interface Nav {
  /** Home and Chat: the tab bar's first tabs and the rail's top. */
  main: NavItem[];
  pages: NavItem[];
  settings: NavItem | null;
  system: NavItem | null;
}

export function useNav(route: Route): Nav {
  const t = useHub((s) => s.t);
  const owner = useHub((s) => s.client?.role === "owner");
  const pending = useHub((s) => s.pending?.length ?? 0);
  const agent = useHub((s) => agentConnection(s.connections) !== null);
  const pages = useHub((s) => s.pages);
  const locale = useHub((s) => s.locale);
  return useMemo(() => {
    const main: NavItem[] = [
      {
        id: "home",
        label: t("nav.home"),
        href: href({ name: "home" }),
        icon: HouseIcon,
        active: route.name === "home",
      },
    ];
    if (owner && agent)
      main.push({
        id: "chat",
        label: t("nav.chat"),
        href: href({ name: "chat" }),
        icon: ChatCircleIcon,
        active: route.name === "chat",
      });
    const pageItems = pages.map((p) => ({
      id: p.id,
      label: pageTitle(p, locale, t),
      href: href({ name: "page", id: p.id, path: [] }),
      icon: p.page.icon,
      active: route.name === "page" && route.id === p.id,
    }));
    const settings: NavItem | null = owner
      ? {
          id: "settings",
          label: t("nav.settings"),
          href: href({ name: "settings" }),
          icon: GearSixIcon,
          active: route.name === "settings",
          badge: pending > 0 ? pending : undefined,
        }
      : null;
    const system: NavItem | null = owner
      ? {
          id: "system",
          label: t("nav.system"),
          href: href({ name: "system" }),
          icon: GraphIcon,
          active: route.name === "system",
        }
      : null;
    return { main, pages: pageItems, settings, system };
  }, [t, owner, agent, pending, pages, locale, route]);
}
