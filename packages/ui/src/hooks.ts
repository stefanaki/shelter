import { useContext, useEffect, useLayoutEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  hostState,
  OpenPageContext,
  PageRouteContext,
  useHost,
  type Entity,
  type HostState,
  type OpenPage,
  type PageRoute,
} from "./host";
import type { ChannelMessage, Role } from "./wire.gen";

export function useEntity(id: string): Entity | undefined {
  return useHost((s) => s.entities[id]);
}

/** `type` matches an entity of that type or of a type below it, as the hub's `entities`. */
type EntityFilter =
  { type?: string; connection?: string } | ((e: Entity) => boolean);

function matches(e: Entity, filter: EntityFilter): boolean {
  if (typeof filter === "function") return filter(e);
  return (
    (filter.type === undefined || e.types.includes(filter.type)) &&
    (filter.connection === undefined || e.connection === filter.connection)
  );
}

/** Entities matching `filter`, in the hub's order; or the entities of `ids`, in their
 * order, leaving out any this client does not see. Pass a stable filter function. A change
 * to another entity draws nothing again. */
export function useEntities(
  filter: EntityFilter | readonly string[],
): Entity[] {
  return useHost(
    useShallow((s: HostState) => {
      if (isIds(filter))
        return filter.flatMap((id) => {
          const e = s.entities[id];
          return e ? [e] : [];
        });
      return s.order.flatMap((id) => {
        const e = s.entities[id];
        return e && matches(e, filter) ? [e] : [];
      });
    }),
  );
}

function isIds(
  filter: EntityFilter | readonly string[],
): filter is readonly string[] {
  return Array.isArray(filter);
}

export function useRole(): Role | null {
  return useHost((s) => s.client?.role ?? null);
}

/** Inside a plugin page: the page's own sub-route (see `PageRoute`). */
export function usePageRoute(): PageRoute {
  return useContext(PageRouteContext);
}

/** Open one of the plugin's pages from outside it, e.g. `open("library", ["item", id])`
 * from a card. */
export function useOpenPage(): OpenPage {
  return useContext(OpenPageContext);
}

/** Calls `onMessage` with the messages of a topic on a connection's channel (architecture
 * §4.5), while both are set and the component is mounted. Frames come often: keep them in
 * a ref, not in state. */
export function useTopic(
  channel: string | null,
  topic: string | null,
  onMessage: (message: ChannelMessage) => void,
): void {
  const latest = useRef(onMessage);
  useLayoutEffect(() => {
    latest.current = onMessage;
  });
  useEffect(() => {
    if (!channel || !topic) return;
    return hostState().watch(channel, topic, (message) =>
      latest.current(message),
    );
  }, [channel, topic]);
}

/** An entity's state value, typed by the caller (`stateOf<LightState>(entity)`). */
export function stateOf<T>(e: Entity | undefined): T | null {
  return e?.state?.value ? (e.state.value as T) : null;
}

/** Live means: the plugin reported it, and it isn't a value restored after a restart. */
export const isLive = (e: Entity) => e.state?.status === "live";
