// What a plugin UI reads and does: entities, actions, the client's role, the surface.
import { useContext, useEffect, useLayoutEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import type { ChannelMsg, ClientOut, EntityOut, PageOut } from "./api.gen";
import { hostState, OpenPageContext, PageRouteContext, SurfaceContext, useHost, type HostState, type OpenPage, type PageRoute, type Surface } from "./host";

export { useBackHandler as useBack } from "./back";
export { useSource as useDataSource } from "./source";
export { useNow } from "./time";

export function useEntity(id: string): EntityOut | undefined {
  return useHost((s) => s.entities[id]);
}

export type EntityFilter =
  | { type?: string; connection?: string; plugin?: string }
  | ((e: EntityOut) => boolean);

export function matches(e: EntityOut, filter: EntityFilter): boolean {
  if (typeof filter === "function") return filter(e);
  return (
    (filter.type === undefined || e.type === filter.type) &&
    (filter.connection === undefined || e.connection === filter.connection) &&
    (filter.plugin === undefined || e.plugin === filter.plugin)
  );
}

/** Entities matching `filter`, in the hub's order. Pass a stable filter function. */
export function useEntities(filter: EntityFilter): EntityOut[] {
  return useHost(
    useShallow((s: HostState) =>
      s.order.flatMap((id) => {
        const e = s.entities[id];
        return e && matches(e, filter) ? [e] : [];
      }),
    ),
  );
}

/** A page this client may see, by its id (`PluginUi.page`). */
export function usePage(id: string): PageOut | undefined {
  return useHost((s) => s.pages.find((p) => p.id === id));
}

/** Run an action: `call(action, args, {entityId, patch}?, confirmed?)`. Pass `confirmed`
 * only after the person agreed to an operation that asks first. Failures are already shown
 * to the person; the returned promise still rejects, so `.catch(() => undefined)` it. */
export function useAction(): HostState["call"] {
  return useHost((s) => s.call);
}

export function useClient(): ClientOut | null {
  return useHost((s) => s.client);
}

export function useRole(): ClientOut["role"] | null {
  return useHost((s) => s.client?.role ?? null);
}

export function useSurface(): Surface {
  return useContext(SurfaceContext);
}

/** Inside a plugin page: the page's own sub-route (see `PageRoute`). */
export function usePageRoute(): PageRoute {
  return useContext(PageRouteContext);
}

/** Open a plugin page from outside it, e.g. `open(page, ["item", id])` from a card. */
export function useOpenPage(): OpenPage {
  return useContext(OpenPageContext);
}

/** The messages of a topic on a plugin's channel (architecture §5.4), while both are set
 * and the component is mounted. Frames come often: keep them in a ref, not in state. */
export function useTopic(channel: string | null, topic: string | null, onMessage: (msg: ChannelMsg) => void): void {
  const latest = useRef(onMessage);
  useLayoutEffect(() => {
    latest.current = onMessage;
  });
  useEffect(() => {
    if (!channel || !topic) return;
    return hostState().watch(channel, topic, (msg) => latest.current(msg));
  }, [channel, topic]);
}

/** An entity's state value, typed by the caller (`stateOf<LightValue>(entity)`). */
export function stateOf<T>(e: EntityOut | undefined): T | null {
  return e?.state?.value ? (e.state.value as unknown as T) : null;
}

/** Live means: the plugin reported it, and it isn't a value restored after a restart. */
export const isLive = (e: EntityOut) => e.state?.status === "live";
