// App state: connection status, entities (with optimistic overlays applied), owner info.
// Fed by the WebSocket; components read it through `useHub`.
import { create } from "zustand";
import { CallFailed } from "@shelter/sdk";
import type {
  ChannelMsg,
  ClientOut,
  ConnectionOut,
  EntityOut,
  HubMessage,
  PageOut,
  PairingNotice,
  PendingOut,
  UiOut,
} from "@shelter/sdk";
import { Connection, type ConnStatus } from "./connection";
import { isLocale, translator, type Locale, type Translate } from "./i18n";
import * as overlay from "./overlay";
import { TopicWatches, type TopicListener } from "./topics";

export interface Notice {
  id: number;
  text: string;
}

export interface HubState {
  status: ConnStatus;
  everOnline: boolean;
  /** The hub's first `sync` has arrived: the entities are all here. */
  synced: boolean;
  client: ClientOut | null;
  /** Entities as the UI should show them: hub value + optimistic patches. */
  entities: Record<string, EntityOut>;
  order: string[];
  /** Plugin pages this client may see, in the hub's order. */
  pages: PageOut[];
  /** The media player this client itself is, once the hub made it one. */
  ownPlayer: string | null;
  /** Plugins' UI modules, by plugin id, from the connections this client sees. */
  uis: Record<string, UiOut | undefined>;
  /** Connections with something this client sees, in the hub's order (home's rows). */
  connections: ConnectionOut[];
  /** Pairing requests waiting for an owner; null until the `pairing` channel answers. */
  pending: PendingOut[] | null;
  notices: Notice[];
  locale: Locale;
  t: Translate;
}

interface Internal {
  raw: Record<string, EntityOut>; // as the hub sent them
  overlays: overlay.Overlay[];
}

export interface HubActions {
  handle(msg: HubMessage): void;
  setStatus(status: ConnStatus): void;
  /** Run an operation; `patch` is applied to the entity's value until the hub confirms. */
  call(
    op: string,
    args: Record<string, unknown>,
    optimistic?: { entityId: string; patch: overlay.Patch },
    confirmed?: boolean,
  ): Promise<unknown>;
  /** Run a query; its caller shows a failure, so no notice. */
  query(op: string, args: Record<string, unknown>): Promise<unknown>;
  notify(text: string): void;
  /** Tell the person something they asked for didn't work, and why. */
  fail(err: unknown): void;
  dismiss(id: number): void;
  setLocale(locale: Locale, remember?: boolean): void;
  tick(now?: number): void;
  /** Watch a topic on a plugin's channel; the returned function stops. */
  watch(channel: string, topic: string, listener: TopicListener): () => void;
  /** Whether the page is hidden; while it is, the hub sends no topic frames. */
  setHidden(hidden: boolean): void;
}

export type Store = HubState & HubActions & Internal;

const LOCALE_KEY = "shelter.locale";
export const PAIRING_CHANNEL = "pairing";
let callSeq = 0;
let noticeSeq = 0;

export function savedLocale(): Locale | null {
  try {
    const v = localStorage.getItem(LOCALE_KEY);
    return isLocale(v) ? v : null;
  } catch {
    return null;
  }
}

function withOverlays(
  raw: Record<string, EntityOut>,
  overlays: overlay.Overlay[],
  ids: Iterable<string>,
  prev: Record<string, EntityOut>,
): Record<string, EntityOut> {
  const out = { ...prev };
  for (const id of ids) {
    const e = raw[id];
    if (!e) {
      delete out[id];
      continue;
    }
    const mine = overlays.filter((o) => o.entityId === id);
    out[id] =
      mine.length && e.state?.value
        ? { ...e, state: { ...e.state, value: overlay.apply(e.state.value, mine, id) } }
        : e;
  }
  return out;
}

/** `list` with the items `mine` picks replaced by `items`, at the place of the first one
 * (or at the end). */
function replaceIn<T>(list: T[], mine: (item: T) => boolean, items: T[]): T[] {
  const kept = list.filter((x) => !mine(x));
  const first = list.findIndex(mine);
  const at = first < 0 ? kept.length : first;
  return [...kept.slice(0, at), ...items, ...kept.slice(at)];
}

function uisOf(connections: ConnectionOut[]): Record<string, UiOut> {
  const uis: Record<string, UiOut> = {};
  for (const c of connections) if (c.ui) uis[c.plugin] = c.ui;
  return uis;
}

export function createHubStore(conn: () => Connection | null) {
  const topics = new TopicWatches((msg) => conn()?.send(msg) ?? false);
  return create<Store>()((set, get) => {
    // Recompute the shown entities for some ids after raw or overlays changed.
    const refresh = (
      raw: Record<string, EntityOut>,
      overlays: overlay.Overlay[],
      ids: Iterable<string>,
    ) => set({ raw, overlays, entities: withOverlays(raw, overlays, ids, get().entities) });

    // A connection's slice replaces its entities, pages and itself; null means it left the
    // view. The slice takes its old place in each list; a new connection's goes last.
    const replaceSlice = (
      id: string,
      connection: ConnectionOut | null,
      entities: EntityOut[],
      pages: PageOut[],
    ) => {
      const { raw: before, order: oldOrder, connections: oldConnections } = get();
      const mine = (e: string) => before[e]?.connection === id;
      const gone = oldOrder.filter(mine);
      const raw = { ...before };
      for (const e of gone) delete raw[e];
      for (const e of entities) raw[e.id] = e;
      const order = replaceIn(oldOrder, mine, entities.map((e) => e.id));
      const index = oldConnections.findIndex((c) => c.id === id);
      const connections =
        connection === null
          ? oldConnections.filter((c) => c.id !== id)
          : index < 0
            ? [...oldConnections, connection]
            : oldConnections.map((c, i) => (i === index ? connection : c));
      set({
        order,
        connections,
        uis: uisOf(connections),
        pages: replaceIn(get().pages, (p) => p.connection === id, pages),
      });
      refresh(raw, get().overlays.filter((o) => o.entityId in raw), [...gone, ...entities.map((e) => e.id)]);
    };

    return {
      status: "connecting",
      everOnline: false,
      synced: false,
      client: null,
      entities: {},
      order: [],
      pages: [],
      ownPlayer: null,
      uis: {},
      connections: [],
      pending: null,
      notices: [],
      locale: "en",
      t: translator("en"),
      raw: {},
      overlays: [],

      handle(msg) {
        switch (msg.type) {
          case "hello":
            set({ client: msg.client });
            topics.connected();
            break;
          case "sync": {
            const raw: Record<string, EntityOut> = {};
            for (const e of msg.entities) raw[e.id] = e;
            const overlays = get().overlays.filter((o) => o.entityId in raw);
            set({
              synced: true,
              raw,
              overlays,
              order: msg.entities.map((e) => e.id),
              connections: msg.connections,
              uis: uisOf(msg.connections),
              pages: msg.pages,
              entities: withOverlays(raw, overlays, Object.keys(raw), {}),
            });
            break;
          }
          case "connection":
            replaceSlice(msg.id, msg.connection, msg.entities, msg.pages);
            // Coalesced on the hub, a restart may arrive as `running` alone.
            if (msg.connection?.status === "running") topics.running(msg.id);
            break;
          case "state": {
            const old = get().raw[msg.id];
            if (!old) break;
            const state = { value: msg.value, status: msg.status, at: msg.at };
            const raw = { ...get().raw, [msg.id]: { ...old, state } };
            refresh(raw, overlay.onState(get().overlays, msg.id), [msg.id]);
            break;
          }
          case "channel":
            if (msg.channel === PAIRING_CHANNEL && Array.isArray(msg.pending)) {
              set({ pending: (msg as ChannelMsg & PairingNotice).pending });
            }
            topics.deliver(msg);
            break;
          default:
            break;
        }
      },

      setStatus(status) {
        set(status === "online" ? { status, everOnline: true } : { status });
      },

      async call(op, args, optimistic, confirmed = false) {
        const c = conn();
        const callId = ++callSeq;
        if (optimistic) {
          const overlays = overlay.add(get().overlays, {
            callId,
            entityId: optimistic.entityId,
            patch: optimistic.patch,
            sentAt: Date.now(),
          });
          refresh(get().raw, overlays, [optimistic.entityId]);
        }
        const settle = (ok: boolean) => {
          if (!optimistic) return;
          const overlays = overlay.onResult(get().overlays, callId, ok, Date.now());
          refresh(get().raw, overlays, [optimistic.entityId]);
        };
        try {
          if (!c) throw new CallFailed({ code: "offline", message: "not connected" });
          const result = await c.call(op, args, confirmed);
          settle(true);
          return result;
        } catch (err) {
          settle(false);
          if (err instanceof CallFailed && err.code === "offline") get().notify(get().t("error.offline"));
          else get().fail(err);
          throw err;
        }
      },

      query(op, args) {
        const c = conn();
        if (!c) return Promise.reject(new CallFailed({ code: "offline", message: "not connected" }));
        return c.call(op, args);
      },

      notify(text) {
        const id = ++noticeSeq;
        set({ notices: [...get().notices, { id, text }].slice(-3) });
        setTimeout(() => get().dismiss(id), 5000);
      },

      fail(err) {
        const message = err instanceof Error ? err.message : String(err);
        get().notify(get().t("error.action", { message }));
      },

      dismiss(id) {
        set({ notices: get().notices.filter((n) => n.id !== id) });
      },

      setLocale(locale, remember = false) {
        if (remember) {
          try {
            localStorage.setItem(LOCALE_KEY, locale);
          } catch {
            /* private mode: not remembered */
          }
        }
        set({ locale, t: translator(locale) });
        document.documentElement.lang = locale;
      },

      watch: (channel, topic, listener) => topics.watch(channel, topic, listener),

      setHidden: (hidden) => topics.setHidden(hidden),

      tick(now = Date.now()) {
        const before = get().overlays;
        const overlays = overlay.expire(before, now);
        if (overlays.length !== before.length) {
          const ids = new Set(before.filter((o) => !overlays.includes(o)).map((o) => o.entityId));
          refresh(get().raw, overlays, ids);
        }
      },
    };
  });
}
