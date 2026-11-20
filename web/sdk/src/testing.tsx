// Test helpers for plugin UIs: a host store without a hub. Calls wait until the test
// resolves or rejects them (or answer at once through `answer`); an optimistic patch is
// shown until its call is rejected.
//
//     const host = fakeHost([entity("tapo.strip", "tapo.light", { on: false })]);
//     render(<LightCard entity={host.entity("tapo.strip")} />);
//     host.calls[0]!.resolve();
import { createStore } from "zustand/vanilla";
import { useEntity } from "./hooks";
import type { PluginUi } from "./index";
import type { EntityOut } from "./api.gen";
import { provideHost, type HostState, type Optimistic } from "./host";
import type { Locale } from "./i18n";

export interface FakeCall {
  action: string;
  args: Record<string, unknown>;
  resolve(value?: unknown): void;
  reject(message?: string): void;
}

export interface FakeHostOptions {
  locale?: Locale;
  role?: "owner" | "guest";
  /** Answer calls right away: return a value (or a promise); throw to fail. */
  answer?(action: string, args: Record<string, unknown>): unknown;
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
    state: { value, available: true, stale: false, updated_at: 0 },
    ...extra,
  };
}

export function fakeHost(entities: EntityOut[] = [], opts: FakeHostOptions = {}) {
  const calls: FakeCall[] = [];
  const notices: string[] = [];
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
      notify: (text) => void notices.push(text),
      async call(action, args, optimistic) {
        const before = optimistic ? get().entities[optimistic.entityId] : undefined;
        if (optimistic) patch(optimistic);
        const restore = () => {
          if (before) set({ entities: { ...get().entities, [before.id]: before } });
        };
        try {
          if (opts.answer) return await opts.answer(action, args);
          return await new Promise((resolve, reject) =>
            calls.push({
              action,
              args,
              resolve: (v) => resolve(v),
              reject: (message = "failed") => reject(new Error(message)),
            }),
          );
        } catch (err) {
          restore();
          get().notify(String(err));
          throw err;
        }
      },
    };
  });
  provideHost(store);
  return {
    store,
    calls,
    notices,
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
    setLocale(locale: Locale) {
      store.setState({ locale });
    },
  };
}

/** A plugin UI's card for one entity, redrawn as the host's entity changes. */
export function Card({ ui, id, surface = "mobile" }: { ui: PluginUi; id: string; surface?: "tv" | "mobile" }) {
  const e = useEntity(id);
  return e ? <>{ui({ slot: "card", entity: e, surface })}</> : null;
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
