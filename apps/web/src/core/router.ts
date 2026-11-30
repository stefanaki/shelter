// Hash routes (#/approve/123456), so the hub serves one page per renderer. A plugin page
// owns everything after its id: #/page/automation.automations/scene/morning.
import { useSyncExternalStore } from "react";

export const SETTINGS_TABS = [
  "connections",
  "devices",
  "pairing",
  "agent",
  "language",
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export type Route =
  | { name: "home" }
  | { name: "approve"; code: string }
  | { name: "settings"; tab?: SettingsTab }
  /** The system map: what runs on the hub now. */
  | { name: "system" }
  /** The live chat, or a past conversation by id. */
  | { name: "chat"; conversation?: string }
  | { name: "page"; id: string; path: string[] }
  /** A hash no route matches. */
  | { name: "missing" };

export function parseRoute(hash: string): Route {
  const parts = hash
    .replace(/^#\/?/, "")
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);
  if (parts[0] === "approve" && parts[1])
    return { name: "approve", code: parts[1] };
  if (parts[0] === "settings") {
    const tab = SETTINGS_TABS.find((t) => t === parts[1]);
    return tab ? { name: "settings", tab } : { name: "settings" };
  }
  if (parts[0] === "system" && parts.length === 1) return { name: "system" };
  if (parts[0] === "chat")
    return parts[1]
      ? { name: "chat", conversation: parts[1] }
      : { name: "chat" };
  if (parts[0] === "page" && parts[1])
    return { name: "page", id: parts[1], path: parts.slice(2) };
  return parts.length === 0 ? { name: "home" } : { name: "missing" };
}

export function href(route: Route): string {
  switch (route.name) {
    case "approve":
      return `#/approve/${route.code}`;
    case "settings":
      return route.tab ? `#/settings/${route.tab}` : "#/settings";
    case "system":
      return "#/system";
    case "chat":
      return route.conversation
        ? `#/chat/${encodeURIComponent(route.conversation)}`
        : "#/chat";
    case "page":
      return ["#/page", route.id, ...route.path]
        .map((p, i) => (i ? encodeURIComponent(p) : p))
        .join("/");
    default:
      return "#/";
  }
}

const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return parseRoute(hash);
}

export function navigate(route: Route): void {
  location.hash = href(route);
}

/** Leave the shell for another site, e.g. a provider's login page. */
export function leave(url: string): void {
  location.assign(url);
}
