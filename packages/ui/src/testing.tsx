import { useMemo, useRef, useState, type ReactNode } from "react";
import { vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { useEntity } from "./hooks";
import {
  DetailRouteContext,
  PageRouteContext,
  provideHost,
  type DetailPlace,
  type DetailRoute,
  type Entity,
  type HostState,
  type PageRoute,
} from "./host";
import * as overlay from "./overlays";
import type { CardSizes, EntityUi, PluginUi } from "./plugin-ui";
import type { ChannelMessage, EventMessage, Locale, Role } from "./wire.gen";

// For a test that waits as a held button repeats, or lays out a graph as GraphView does.
export { REPEAT_DELAY_MS, REPEAT_EVERY_MS } from "./components/shelter/repeat";
export { layoutGraph } from "./components/shelter/graphLayout";

export interface FakeCall {
  target: string;
  op: string;
  args: object;
  confirmed: boolean;
  resolve(value?: unknown): void;
  reject(message?: string): void;
}

// The fake hub has no clock: every change is sent and answered at this time.
const NO_CLOCK = 0;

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
  // What the hub sent, kept apart from the optimistic changes laid over it.
  const hub = new Map(entities.map((e) => [e.id, e]));
  let overlays: overlay.Overlay[] = [];
  let callSeq = 0;
  const redraw = (id: string) => {
    const e = hub.get(id);
    if (e)
      store.setState({
        entities: {
          ...store.getState().entities,
          [id]: overlay.overlaid(e, overlays),
        },
      });
  };
  const settle = (callId: number, ok: boolean) => {
    const settled = overlays.find((o) => o.callId === callId);
    if (!settled) return;
    overlays = overlay.onResult(overlays, callId, ok, NO_CLOCK);
    redraw(settled.change.entityId);
  };
  const store = createStore<HostState>()((_set, get) => {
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
        const { optimistic, confirmed = false, quiet = false } = options;
        callSeq += 1;
        const callId = callSeq;
        if (optimistic) {
          overlays = overlay.add(overlays, {
            callId,
            change: optimistic,
            sentAt: NO_CLOCK,
          });
          redraw(optimistic.entityId);
        }
        try {
          const result = opts.answer
            ? await opts.answer(target, op, args, confirmed)
            : await waitFor(target, op, args, confirmed);
          settle(callId, true);
          return result;
        } catch (err) {
          settle(callId, false);
          if (!quiet) get().notify(String(err));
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
    /** A state update from the hub, which ends the entity's changes it has caught up with. */
    setValue(id: string, value: Record<string, unknown>) {
      const e = hub.get(id);
      if (!e?.state) throw new Error(`no entity ${id}`);
      hub.set(id, { ...e, state: { ...e.state, value } });
      overlays = overlay.onState(overlays, id, value);
      redraw(id);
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

/** A plugin UI's detail view for one entity, opened at `at`; `close` is what its `close`
 * calls. A `DetailLink` in it opens the other detail in its place, as the shell does; the
 * shown one is on the wrapper's `data-detail` (`<entity>` or `<entity>@<place>`). A new `id` or
 * `at` opens that detail afresh, as the shell's dialog does. */
export function Detail(props: DetailProps) {
  return <OpenedDetail key={`${props.id}@${props.at ?? ""}`} {...props} />;
}

interface DetailProps {
  ui: PluginUi;
  id: string;
  at?: string | null;
  close?(): void;
}

function OpenedDetail({
  ui,
  id,
  at = null,
  close = () => undefined,
}: DetailProps) {
  const [places, setPlaces] = useState<DetailPlace[]>([{ entity: id, at }]);
  const arrived = useRef(false);
  const place = places[places.length - 1]!;
  const route = useMemo<DetailRoute>(
    () => ({
      open: (next) => {
        arrived.current = false;
        setPlaces((shown) => [...shown, next]);
      },
      returnedFrom: null,
      arrive: () => {
        if (arrived.current) return false;
        arrived.current = true;
        return true;
      },
    }),
    [],
  );
  const e = useEntity(place.entity);
  const entry = e && entryFor(ui, e);
  if (!e || !entry?.detail) return null;
  return (
    <DetailRouteContext.Provider value={route}>
      <div
        data-detail={
          place.at === null ? place.entity : `${place.entity}@${place.at}`
        }
      >
        <entry.detail
          key={places.length}
          entity={e}
          close={close}
          at={place.at}
        />
      </div>
    </DetailRouteContext.Provider>
  );
}

/** Whether `element` is a `Place`: one the detail can open at. */
export function isPlace(element: Element): boolean {
  return element.hasAttribute("data-place");
}

/** Whether `element` is hidden from the eye and left to a screen reader (`sr-only`), on its
 * own or inside a hidden element. */
export function isVisuallyHidden(element: Element): boolean {
  return element.closest(".sr-only") !== null;
}

/** The screen `window.matchMedia` reads (jsdom has none). */
export interface FakeScreen {
  /** Answer each query anew, as a screen that turns or changes its scheme does, and tell
   * every list's listeners. */
  change(matches: (query: string) => boolean): void;
  /** How many listeners the lists have. */
  readonly listeners: number;
}

/** Makes `window.matchMedia` answer each query by `matches` (`(min-width: 768px)`,
 * `(prefers-reduced-motion: reduce)`), until `vi.restoreAllMocks()`. */
export function fakeScreen(matches: (query: string) => boolean): FakeScreen {
  let answer = matches;
  const listeners = new Set<EventListenerOrEventListenerObject>();
  const list = (query: string): MediaQueryList => ({
    get matches() {
      return answer(query);
    },
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: (
      _type: string,
      listener: EventListenerOrEventListenerObject,
    ) => listeners.add(listener),
    removeEventListener: (
      _type: string,
      listener: EventListenerOrEventListenerObject,
    ) => listeners.delete(listener),
    dispatchEvent: () => false,
  });
  vi.spyOn(window, "matchMedia").mockImplementation(list);
  return {
    change(next) {
      answer = next;
      for (const listener of listeners) {
        const event = new Event("change");
        if (typeof listener === "function") listener(event);
        else listener.handleEvent(event);
      }
    },
    get listeners() {
      return listeners.size;
    },
  };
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
