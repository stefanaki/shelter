import { createContext } from "react";
import { useStore, type StoreApi } from "zustand";
import type {
  ChannelMessage,
  ClientOut,
  EntityOut,
  EventMessage,
  Locale,
  StateMessage,
} from "./wire.gen";

/** An entity's state as the last `state` message gave it. */
export type EntityState = Pick<StateMessage, "value" | "status" | "at">;

/** An entity as a plugin UI gets it: the wire's entity with its state, null before the
 * first `state` message. */
export interface Entity extends EntityOut {
  state: EntityState | null;
}

/** One item of a list in an entity's state value: the item at `index` of the list at
 * `key`, its keys in `patch` replaced. */
export interface ItemPatch {
  key: string;
  index: number;
  patch: Record<string, unknown>;
}

/** A change a call is expected to make, shown right away and rolled back if it fails: a
 * patch of the entity's state value, a patch of one item of a list in it, or a rename's
 * new name. */
export type Optimistic =
  | { entityId: string; patch: Record<string, unknown> }
  | { entityId: string; item: ItemPatch }
  | { entityId: string; name: string };

export interface CallOptions {
  optimistic?: Optimistic;
  /** The person agreed to it, for an operation that asks first (`confirm`). */
  confirmed?: boolean;
  /** The caller shows a failure in place, with its reason: the host says nothing of it. */
  quiet?: boolean;
}

/** What the shell's store offers plugin UIs. */
export interface HostState {
  /** Entities as the UI should show them: the hub's value with optimistic patches. */
  entities: Record<string, Entity>;
  /** Entity ids in the hub's order. */
  order: string[];
  locale: Locale;
  client: ClientOut | null;
  /** True while the shell's socket is online (optional for test doubles). */
  online?: boolean;
  /** Call an operation of an entity or a connection as this client. Failures are shown to
   * the person and rethrown. */
  call(
    target: string,
    op: string,
    args: object,
    options?: CallOptions,
  ): Promise<unknown>;
  /** Call an operation that reads. Failures are rethrown only: the caller shows them. */
  query(target: string, op: string, args: object): Promise<unknown>;
  /** A short message at the bottom of the screen. */
  notify(text: string): void;
  /** Watch a topic on a connection's channel: `listener` gets each of
   * its messages until the returned function is called. */
  watch(
    channel: string,
    topic: string,
    listener: (message: ChannelMessage) => void,
  ): () => void;
  /** Every event of an entity this client sees, until the returned function is called. */
  watchEvents(listener: (event: EventMessage) => void): () => void;
}

export type HostStore = Pick<
  StoreApi<HostState>,
  "getState" | "getInitialState" | "subscribe"
>;

let host: HostStore | null = null;

export function provideHost(store: HostStore): void {
  host = store;
}

function currentHost(): HostStore {
  if (!host)
    throw new Error(
      "@shelter/sdk: no host (the shell calls provideHost at startup)",
    );
  return host;
}

export function useHost<T>(selector: (s: HostState) => T): T {
  return useStore(currentHost(), selector);
}

export function hostState(): HostState {
  return currentHost().getState();
}

/** Where a plugin page is: the part of the shell's route after the page's own (e.g. on
 * the phone `#/page/automations/scene/morning` is ["scene", "morning"]). A page moves
 * within itself with `href` (for links) and `navigate`. */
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

/** Opens one of the plugin's pages, at a place in it (a `PageRoute.path`), from outside the
 * page: a card opens its plugin's page. The shell provides it. */
export type OpenPage = (page: string, path?: string[]) => void;
export const OpenPageContext = createContext<OpenPage>(() => undefined);

/** A place in an entity's detail: its detail, at the `Place` named `at` (null for its top). */
export interface DetailPlace {
  entity: string;
  at: string | null;
}

/** How a detail opens another, as the shell gives it to what it draws. */
export interface DetailRoute {
  /** Opens `place`. From a detail, it shows over that detail, with a way back to it. */
  open(place: DetailPlace): void;
  /** The place this detail was just come back from, while it shows again; else null. */
  returnedFrom: DetailPlace | null;
  /** True once for each detail opened at a place: its `Place` shows itself then, and not
   * again when it mounts anew (a section folded and unfolded). */
  arrive(): boolean;
}

export const DetailRouteContext = createContext<DetailRoute>({
  open: () => undefined,
  returnedFrom: null,
  arrive: () => false,
});
