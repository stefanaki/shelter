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
import type { CardSizes, PluginUi } from "./index";
import type { ChannelMsg, EntityOut, PageOut } from "./api.gen";
import { PageRouteContext, provideHost, type HostState, type Optimistic, type PageRoute } from "./host";
import type { Locale } from "./i18n";
import { ListCache, ListCacheContext } from "./media/cache";

export interface FakeCall {
  action: string;
  args: Record<string, unknown>;
  confirmed: boolean;
  resolve(value?: unknown): void;
  reject(message?: string): void;
}

export interface FakeHostOptions {
  locale?: Locale;
  role?: "owner" | "guest";
  pages?: PageOut[];
  /** The media player this client is. */
  ownPlayer?: string;
  /** Answer calls and queries right away: return a value (or a promise); throw to fail.
   * `confirmed` is the call's (false for a query). */
  answer?(action: string, args: Record<string, unknown>, confirmed: boolean): unknown;
}

export function entity(
  id: string,
  type: string,
  value: Record<string, unknown> = {},
  extra: Partial<EntityOut> = {},
): EntityOut {
  const connection = id.split(".")[0] ?? "test";
  return {
    id,
    plugin: connection,
    connection,
    type,
    name: id,
    capabilities: [],
    options: {},
    ranges: {},
    guests: false,
    state: { value, status: "live", at: 0 },
    ...extra,
  };
}

export function fakeHost(entities: EntityOut[] = [], opts: FakeHostOptions = {}) {
  const calls: FakeCall[] = [];
  const watching: { channel: string; topic: string; listener: (msg: ChannelMsg) => void }[] = [];
  const notices: string[] = [];
  const waitFor = (action: string, args: Record<string, unknown>, confirmed = false) =>
    new Promise((resolve, reject) =>
      calls.push({
        action,
        args,
        confirmed,
        resolve: (v) => resolve(v),
        reject: (message = "failed") => reject(new Error(message)),
      }),
    );
  const store = createStore<HostState>()((set, get) => {
    const patch = (o: Optimistic, undo = false) => {
      const e = get().entities[o.entityId];
      if (!e?.state) return;
      const value = undo ? { ...e.state.value } : { ...e.state.value, ...o.patch };
      set({ entities: { ...get().entities, [e.id]: { ...e, state: { ...e.state, value } } } });
    };
    return {
      entities: Object.fromEntries(entities.map((e) => [e.id, e])),
      order: entities.map((e) => e.id),
      locale: opts.locale ?? "en",
      client: { id: "c1", name: "test", role: opts.role ?? "owner", created_at: 0, last_seen_at: null },
      pages: opts.pages ?? [],
      ownPlayer: opts.ownPlayer ?? null,
      notify: (text) => void notices.push(text),
      async call(action, args, optimistic, confirmed = false) {
        const before = optimistic ? get().entities[optimistic.entityId] : undefined;
        if (optimistic) patch(optimistic);
        const restore = () => {
          if (before) set({ entities: { ...get().entities, [before.id]: before } });
        };
        try {
          if (opts.answer) return await opts.answer(action, args, confirmed);
          return await waitFor(action, args, confirmed);
        } catch (err) {
          restore();
          get().notify(String(err));
          throw err;
        }
      },
      async query(op, args) {
        if (opts.answer) return await opts.answer(op, args, false);
        return await waitFor(op, args);
      },
      watch(channel, topic, listener) {
        const w = { channel, topic, listener };
        watching.push(w);
        return () => {
          const at = watching.indexOf(w);
          if (at >= 0) watching.splice(at, 1);
        };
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
      for (const w of watching.filter((x) => x.channel === channel && x.topic === topic)) {
        w.listener({ type: "channel", channel, topic, ...body });
      }
    },
    entity: (id: string) => store.getState().entities[id]!,
    /** A state update from the hub. */
    setValue(id: string, value: Record<string, unknown>) {
      const e = store.getState().entities[id];
      if (!e?.state) throw new Error(`no entity ${id}`);
      store.setState({ entities: { ...store.getState().entities, [id]: { ...e, state: { ...e.state, value } } } });
    },
    setEntities(list: EntityOut[]) {
      store.setState({
        entities: Object.fromEntries(list.map((e) => [e.id, e])),
        order: list.map((e) => e.id),
      });
    },
    setPages(pages: PageOut[]) {
      store.setState({ pages });
    },
    setLocale(locale: Locale) {
      store.setState({ locale });
    },
  };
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
  if (!e || !ui.card) return null;
  const [w, h] = ui.sizes?.[e.type]?.[size] ?? [4, 2];
  return <ui.card entity={e} size={{ w, h }} />;
}

/** A plugin UI's detail view for one entity. */
export function Detail({ ui, id }: { ui: PluginUi; id: string }) {
  const e = useEntity(id);
  return e && ui.detail ? <ui.detail entity={e} /> : null;
}

/** Calls as sent, and a host whose calls never answer (optimistic patches stay). */
export function recordingHost(entities: EntityOut[], opts: Omit<FakeHostOptions, "answer"> = {}) {
  const sent: { action: string; args: Record<string, unknown> }[] = [];
  const host = fakeHost(entities, {
    ...opts,
    answer(action, args) {
      sent.push({ action, args });
      return new Promise(() => undefined);
    },
  });
  return { ...host, sent };
}

/** A plugin page's route and list cache as the shell gives them, in memory: `navigate` adds
 * a place, `back` goes to the one before, else to its fallback. The path is on the wrapper's
 * `data-path`, its parts joined with "/". */
export function MemoryRoute({ start = [], children }: { start?: string[]; children: ReactNode }) {
  const [trail, setTrail] = useState<string[][]>([start]);
  const [lists] = useState(() => new ListCache());
  const path = trail[trail.length - 1]!;
  const route = useMemo<PageRoute>(
    () => ({
      path,
      href: (to) => `#/${to.join("/")}`,
      navigate: (to) => setTrail((t) => [...t, to]),
      replace: (to) => setTrail((t) => [...t.slice(0, -1), to]),
      back: (fallback) => setTrail((t) => (t.length > 1 ? t.slice(0, -1) : [fallback])),
    }),
    [path],
  );
  return (
    <PageRouteContext.Provider value={route}>
      <ListCacheContext.Provider value={lists}>
        <div data-path={path.join("/")}>{children}</div>
      </ListCacheContext.Provider>
    </PageRouteContext.Provider>
  );
}
