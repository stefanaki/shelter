// The shell this SDK runs in. The shell provides its store once at startup
// (`provideHost`); every hook here reads from it. A plugin UI never sees the shell's
// internals, only this interface and the hooks built on it.
import { createContext } from "react";
import { useStore, type StoreApi } from "zustand";
import type { ChannelMsg, ClientOut, EntityOut, PageOut } from "./api.gen";
import type { Locale } from "./i18n";

/** A change an action is expected to make, shown right away and rolled back if it fails. */
export interface Optimistic {
  entityId: string;
  patch: Record<string, unknown>;
}

/** What the shell's store offers plugin UIs. */
export interface HostState {
  /** Entities as the UI should show them: the hub's value with optimistic patches. */
  entities: Record<string, EntityOut>;
  /** Entity ids in the hub's order. */
  order: string[];
  locale: Locale;
  client: ClientOut | null;
  /** The plugin pages this client may see, in the hub's order. */
  pages: PageOut[];
  /** The media player this client itself is (architecture §6.3), once the hub made it one. */
  ownPlayer: string | null;
  /** Run an action as this client. Failures are shown to the person and rethrown.
   * `confirmed`: the person agreed to it, for an operation that asks first (`confirm`). */
  call(
    action: string,
    args: Record<string, unknown>,
    optimistic?: Optimistic,
    confirmed?: boolean,
  ): Promise<unknown>;
  /** Run a query as this client. Failures are rethrown only: the caller shows them. */
  query(op: string, args: Record<string, unknown>): Promise<unknown>;
  /** A short message at the bottom of the screen. */
  notify(text: string): void;
  /** Watch a topic on a plugin's channel (architecture §5.4): `listener` gets each of its
   * messages until the returned function is called. */
  watch(channel: string, topic: string, listener: (msg: ChannelMsg) => void): () => void;
}

export type HostStore = Pick<StoreApi<HostState>, "getState" | "getInitialState" | "subscribe">;

let host: HostStore | null = null;

export function provideHost(store: HostStore): void {
  host = store;
}

function currentHost(): HostStore {
  if (!host) throw new Error("@shelter/sdk: no host (the shell calls provideHost at startup)");
  return host;
}

export function useHost<T>(selector: (s: HostState) => T): T {
  return useStore(currentHost(), selector);
}

export function hostState(): HostState {
  return currentHost().getState();
}

/** Where a plugin page is: the part of the shell's route after the page's own (e.g. on
 * the phone `#/page/automation.automations/scene/morning` is ["scene", "morning"]). A page
 * moves within itself with `href` (for links) and `navigate`. */
export interface PageRoute {
  path: string[];
  href(path: string[]): string;
  navigate(path: string[]): void;
  /** Another view of the same place (a sort, a filter, a tab) in place of this entry, so
   * Back does not step through each one. */
  replace(path: string[]): void;
  /** Back to the previous place while it is in this page, also after a reload; else to
   * `fallback`, the place's parent, in place of this entry (a link from outside). */
  back(fallback: string[]): void;
}

export const PageRouteContext = createContext<PageRoute>({
  path: [],
  href: () => "#",
  navigate: () => undefined,
  replace: () => undefined,
  back: () => undefined,
});

/** Opens a plugin page, at a place in it (a `PageRoute.path`), from outside the page: a card
 * opens its plugin's page. The shell provides it. */
export type OpenPage = (page: string, path?: string[]) => void;
export const OpenPageContext = createContext<OpenPage>(() => undefined);
