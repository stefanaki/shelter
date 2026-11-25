// Test helpers for plugin UIs: a host store without a hub. Calls wait until the test
// resolves or rejects them (or answer at once through `answer`); an optimistic patch is
// shown until its call is rejected. Queries go the same way but show no notice.
//
//     const host = fakeHost([entity("tapo.strip", "tapo.light", { on: false })]);
//     render(<Card ui={TapoUi} id="tapo.strip" size="min" />);
//     host.calls[0]!.resolve();
import { useMemo, useState, type ReactNode } from "react";
import { createStore } from "zustand/vanilla";
import { useEntity } from "./hooks";
import {
  PageRouteContext,
  provideHost,
  type Entity,
  type HostState,
  type Optimistic,
  type PageRoute,
} from "./host";
import type { CardSizes, EntityUi, PluginUi } from "./plugin-ui";
import type { ChannelMessage, EventMessage, Locale, Role } from "./wire.gen";

export interface FakeCall {
  target: string;
  op: string;
  args: object;
  confirmed: boolean;
  resolve(value?: unknown): void;
  reject(message?: string): void;
}

export interface FakeHostOptions {
  locale?: Locale;
  role?: Role;
  /** Answer calls and queries right away: return a value (or a promise); throw to fail.
   * `confirmed` is the call's (false for a query). */
  answer?(
    target: string,
    op: string,
    args: object,
    confirmed: boolean,
  ): unknown;
}

/** A live entity of `types` (most specific first), its connection taken from its id. */
export function entity(
  id: string,
  types: string | string[],
  value: Record<string, unknown> = {},
  extra: Partial<Entity> = {},
): Entity {
  return {
    id,
    connection: id.split(".")[0] ?? "test",
    name: id,
    types: typeof types === "string" ? [types] : types,
    guests: false,
    state: { value, status: "live", at: 0 },
    ...extra,
  };
}

export function fakeHost(entities: Entity[] = [], opts: FakeHostOptions = {}) {
  const calls: FakeCall[] = [];
  const watching: {
    channel: string;
    topic: string;
    listener: (message: ChannelMessage) => void;
  }[] = [];
  const eventListeners = new Set<(event: EventMessage) => void>();
  const notices: string[] = [];
  const waitFor = (
    target: string,
    op: string,
    args: object,
    confirmed = false,
  ) =>
    new Promise((resolve, reject) =>
      calls.push({
        target,
        op,
        args,
        confirmed,
        resolve: (v) => resolve(v),
        reject: (message = "failed") => reject(new Error(message)),
      }),
    );
  const store = createStore<HostState>()((set, get) => {
    const patch = (o: Optimistic) => {
      const e = get().entities[o.entityId];
      if (!e?.state) return;
      const value = { ...e.state.value, ...o.patch };
      set({
        entities: {
          ...get().entities,
          [e.id]: { ...e, state: { ...e.state, value } },
        },
      });
    };
    return {
      entities: Object.fromEntries(entities.map((e) => [e.id, e])),
      order: entities.map((e) => e.id),
      locale: opts.locale ?? "en",
      client: {
        id: "c1",
        name: "test",
        role: opts.role ?? "owner",
        created_at: 0,
        last_seen_at: null,
      },
      notify: (text) => void notices.push(text),
      async call(target, op, args, options = {}) {
        const { optimistic, confirmed = false } = options;
        const before = optimistic
          ? get().entities[optimistic.entityId]
          : undefined;
        if (optimistic) patch(optimistic);
        const restore = () => {
          if (before)
            set({ entities: { ...get().entities, [before.id]: before } });
        };
        try {
          if (opts.answer)
            return await opts.answer(target, op, args, confirmed);
          return await waitFor(target, op, args, confirmed);
        } catch (err) {
          restore();
          get().notify(String(err));
          throw err;
        }
      },
      async query(target, op, args) {
        if (opts.answer) return await opts.answer(target, op, args, false);
        return await waitFor(target, op, args);
      },
      watch(channel, topic, listener) {
        const w = { channel, topic, listener };
        watching.push(w);
        return () => {
          const at = watching.indexOf(w);
          if (at >= 0) watching.splice(at, 1);
        };
      },
      watchEvents(listener) {
        eventListeners.add(listener);
        return () => void eventListeners.delete(listener);
      },
    };
  });
  provideHost(store);
  return {
    store,
    calls,
    notices,
    /** The topics watched now, as `channel topic`. */
    watched: () => watching.map((w) => `${w.channel} ${w.topic}`),
    /** A message from the hub on a watched topic. */
    publish(channel: string, topic: string, body: Record<string, unknown>) {
      for (const w of watching.filter(
        (x) => x.channel === channel && x.topic === topic,
      )) {
        w.listener({ type: "channel", channel, topic, ...body });
      }
    },
    /** An event from the hub. */
    emit(entity: string, event: string, data: Record<string, unknown> = {}) {
      for (const listener of eventListeners)
        listener({ type: "event", entity, event, data });
    },
    entity: (id: string) => store.getState().entities[id]!,
    /** A state update from the hub. */
    setValue(id: string, value: Record<string, unknown>) {
      const e = store.getState().entities[id];
      if (!e?.state) throw new Error(`no entity ${id}`);
      store.setState({
        entities: {
          ...store.getState().entities,
          [id]: { ...e, state: { ...e.state, value } },
        },
      });
    },
    setLocale(locale: Locale) {
      store.setState({ locale });
    },
  };
}

/** The entry of the entity's first type that `ui` registers, as the shell picks it. */
function entryFor(ui: PluginUi, e: Entity): EntityUi | undefined {
  const type = e.types.find((t) => ui.entities?.[t]);
  return type === undefined ? undefined : ui.entities?.[type];
}

/** A plugin UI's card for one entity at one of its type's sizes (the default one unless
 * `size` says), redrawn as the host's entity changes. */
export function Card({
  ui,
  id,
  size = "default",
}: {
  ui: PluginUi;
  id: string;
  size?: keyof CardSizes;
}) {
  const e = useEntity(id);
  const entry = e && entryFor(ui, e);
  if (!e || !entry?.card) return null;
  const [w, h] = entry.sizes?.[size] ?? [4, 2];
  return <entry.card entity={e} size={{ w, h }} />;
}

/** A plugin UI's detail view for one entity; `close` is what its `close` calls. */
export function Detail({
  ui,
  id,
  close = () => undefined,
}: {
  ui: PluginUi;
  id: string;
  close?(): void;
}) {
  const e = useEntity(id);
  const entry = e && entryFor(ui, e);
  return e && entry?.detail ? <entry.detail entity={e} close={close} /> : null;
}

/** Calls as sent, and a host whose calls never answer (optimistic patches stay). */
export function recordingHost(
  entities: Entity[],
  opts: Omit<FakeHostOptions, "answer"> = {},
) {
  const sent: { target: string; op: string; args: object }[] = [];
  const host = fakeHost(entities, {
    ...opts,
    answer(target, op, args) {
      sent.push({ target, op, args });
      return new Promise(() => undefined);
    },
  });
  return { ...host, sent };
}

/** A plugin page's route as the shell gives it, in memory: `navigate` adds a place, `back`
 * goes to the one before, else to its fallback. The path is on the wrapper's `data-path`,
 * its parts joined with "/". */
export function MemoryRoute({
  start = [],
  children,
}: {
  start?: string[];
  children: ReactNode;
}) {
  const [trail, setTrail] = useState<string[][]>([start]);
  const path = trail[trail.length - 1]!;
  const route = useMemo<PageRoute>(
    () => ({
      path,
      href: (to) => `#/${to.join("/")}`,
      navigate: (to) => setTrail((t) => [...t, to]),
      replace: (to) => setTrail((t) => [...t.slice(0, -1), to]),
      back: (fallback) =>
        setTrail((t) => (t.length > 1 ? t.slice(0, -1) : [fallback])),
    }),
    [path],
  );
  return (
    <PageRouteContext.Provider value={route}>
      <div data-path={path.join("/")}>{children}</div>
    </PageRouteContext.Provider>
  );
}
