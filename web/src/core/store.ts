// The shell's state, fed by the socket: its status, the connections and entities this client
// sees with each entity's state (optimistic patches laid over it), the pages, the pending
// pairings, notices and the locale. It is the SDK's host (`HostState`): plugin UIs read it
// through the SDK's hooks, the shell through `useHub`.
import { create } from "zustand";
import {
  CallFailed,
  isLocale,
  type ChannelMessage,
  type ConnectionMessage,
  type ConnectionOut,
  type Entity,
  type EntityOut,
  type EntityState,
  type EventMessage,
  type HostState,
  type HubMessage,
  type Locale,
  type PairingNotice,
  type PendingOut,
  type UiOut,
} from "@shelter/sdk";
import type { Connection, ConnStatus } from "./connection";
import { translator, type Translate } from "./i18n";
import * as overlay from "./overlay";
import { TopicWatches } from "./topics";
import { shownPages, type ShownPage } from "./view";

export interface Notice {
  id: number;
  text: string;
}

export interface HubState extends HostState {
  status: ConnStatus;
  everOnline: boolean;
  /** The hub's first `sync` has arrived: the entities are all here. */
  synced: boolean;
  /** The connections this client sees, in the hub's order. */
  connections: ConnectionOut[];
  /** Each plugin's UI bundle by plugin, in the hub's order of its connections; null for a
   * plugin without one. */
  uis: Record<string, UiOut | null>;
  /** The plugin pages this client sees, in the hub's order. */
  pages: ShownPage[];
  /** Pairing requests waiting for an owner; null until the `pairing` channel answers. */
  pending: PendingOut[] | null;
  notices: Notice[];
  t: Translate;
}

export interface HubActions {
  handle(message: HubMessage): void;
  setStatus(status: ConnStatus): void;
  /** Tells the person that something they asked for did not work, and why. */
  fail(error: unknown): void;
  dismiss(id: number): void;
  setLocale(locale: Locale, remember?: boolean): void;
  /** Drops the optimistic patches whose state never came. */
  tick(now?: number): void;
  /** Whether the page is hidden; while it is, the hub sends no topic frames. */
  setHidden(hidden: boolean): void;
}

export type Store = HubState & HubActions;

const LOCALE_KEY = "shelter.locale";
export const PAIRING_CHANNEL = "pairing";
const NOTICE_MS = 5000;

export function savedLocale(): Locale | null {
  try {
    const saved = localStorage.getItem(LOCALE_KEY);
    return isLocale(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** An entity as the UI shows it: its state with the optimistic patches of its calls. */
function shown(
  entity: EntityOut,
  state: EntityState | null,
  overlays: overlay.Overlay[],
): Entity {
  if (!state?.value || !overlays.some((o) => o.entityId === entity.id))
    return { ...entity, state };
  return {
    ...entity,
    state: { ...state, value: overlay.apply(state.value, overlays, entity.id) },
  };
}

/** `list` with the items `mine` picks replaced by `items`, at the place of the first one
 * (or at the end). */
function replaceIn<T>(list: T[], mine: (item: T) => boolean, items: T[]): T[] {
  const kept = list.filter((x) => !mine(x));
  const first = list.findIndex(mine);
  const at = first < 0 ? kept.length : first;
  return [...kept.slice(0, at), ...items, ...kept.slice(at)];
}

/** `connections` with `id` replaced by `connection` in its place, removed when null, and
 * added last when new. */
function replaceConnection(
  connections: ConnectionOut[],
  id: string,
  connection: ConnectionOut | null,
): ConnectionOut[] {
  if (connection === null) return connections.filter((c) => c.id !== id);
  const index = connections.findIndex((c) => c.id === id);
  if (index < 0) return [...connections, connection];
  return connections.map((c, i) => (i === index ? connection : c));
}

function uisOf(connections: ConnectionOut[]): Record<string, UiOut | null> {
  const uis: Record<string, UiOut | null> = {};
  for (const c of connections) uis[c.plugin] = uis[c.plugin] ?? c.ui;
  return uis;
}

function offline(): CallFailed {
  return new CallFailed({ code: "offline", message: "not connected" });
}

/** What the store needs of the socket. */
export type HubSocket = Pick<Connection, "send" | "call">;

export function createHubStore(connection: () => HubSocket | null) {
  const topics = new TopicWatches(
    (message) => connection()?.send(message) ?? false,
  );
  const eventListeners = new Set<(event: EventMessage) => void>();
  // What the hub sent, kept apart from the optimistic patches laid over it.
  let raw: Record<string, EntityOut> = {};
  let states: Record<string, EntityState> = {};
  let overlays: overlay.Overlay[] = [];
  let callSeq = 0;
  let noticeSeq = 0;

  return create<Store>()((set, get) => {
    /** The shown entities with `ids` drawn again from `raw`, `states` and `overlays`. */
    const redrawn = (
      ids: Iterable<string>,
      base: Record<string, Entity> = get().entities,
    ): Record<string, Entity> => {
      const entities = { ...base };
      for (const id of ids) {
        const entity = raw[id];
        if (entity) entities[id] = shown(entity, states[id] ?? null, overlays);
        else delete entities[id];
      }
      return entities;
    };

    const viewOf = (connections: ConnectionOut[]) => ({
      connections,
      uis: uisOf(connections),
      pages: shownPages(connections, get().client?.role ?? null),
    });

    /** Keeps the states of the entities in `raw` only. */
    const keepKnownStates = () => {
      states = Object.fromEntries(
        Object.entries(states).filter(([id]) => id in raw),
      );
      overlays = overlays.filter((o) => o.entityId in raw);
    };

    // A connection's slice replaces its entities and itself, in their old places; a new
    // connection's goes last. An entity it still lists keeps its state until its next
    // `state` message, so its card does not blink.
    const replaceSlice = ({ id, connection, entities }: ConnectionMessage) => {
      const known = raw;
      const mine = (entity: string) => known[entity]?.connection === id;
      const gone = get().order.filter(mine);
      const order = replaceIn(
        get().order,
        mine,
        entities.map((e) => e.id),
      );
      raw = { ...known };
      for (const entity of gone) delete raw[entity];
      for (const entity of entities) raw[entity.id] = entity;
      keepKnownStates();
      set({
        ...viewOf(replaceConnection(get().connections, id, connection)),
        order,
        entities: redrawn([...gone, ...entities.map((e) => e.id)]),
      });
    };

    return {
      status: "connecting",
      everOnline: false,
      synced: false,
      client: null,
      entities: {},
      order: [],
      connections: [],
      uis: {},
      pages: [],
      pending: null,
      notices: [],
      locale: "en",
      t: translator("en"),

      handle(message) {
        switch (message.type) {
          case "hello":
            set({
              client: message.client,
              pages: shownPages(get().connections, message.client.role),
            });
            topics.connected();
            break;
          case "sync":
            // After a reconnect too, a known state stays until the entity's next `state`.
            raw = Object.fromEntries(message.entities.map((e) => [e.id, e]));
            keepKnownStates();
            set({
              ...viewOf(message.connections),
              synced: true,
              order: message.entities.map((e) => e.id),
              entities: redrawn(Object.keys(raw), {}),
            });
            break;
          case "connection":
            replaceSlice(message);
            // Coalesced on the hub, a restart may arrive as `running` alone.
            if (message.connection?.status === "running")
              topics.running(message.id);
            break;
          case "state":
            if (!raw[message.id]) break;
            states = {
              ...states,
              [message.id]: {
                value: message.value,
                status: message.status,
                at: message.at,
              },
            };
            overlays = overlay.onState(overlays, message.id);
            set({ entities: redrawn([message.id]) });
            break;
          case "event":
            for (const listener of eventListeners) listener(message);
            break;
          case "channel":
            if (
              message.channel === PAIRING_CHANNEL &&
              Array.isArray(message.pending)
            ) {
              set({
                pending: (message as ChannelMessage & PairingNotice).pending,
              });
            }
            topics.deliver(message);
            break;
          case "result":
            break;
        }
      },

      setStatus(status) {
        set(status === "online" ? { status, everOnline: true } : { status });
      },

      async call(target, op, args, options = {}) {
        const { optimistic, confirmed = false } = options;
        const callId = ++callSeq;
        const settle = (ok: boolean) => {
          if (!optimistic) return;
          overlays = overlay.onResult(overlays, callId, ok, Date.now());
          set({ entities: redrawn([optimistic.entityId]) });
        };
        if (optimistic) {
          overlays = overlay.add(overlays, {
            callId,
            entityId: optimistic.entityId,
            patch: optimistic.patch,
            sentAt: Date.now(),
          });
          set({ entities: redrawn([optimistic.entityId]) });
        }
        try {
          const socket = connection();
          if (!socket) throw offline();
          const result = await socket.call(target, op, args, confirmed);
          settle(true);
          return result;
        } catch (error) {
          settle(false);
          if (error instanceof CallFailed && error.code === "offline")
            get().notify(get().t("error.offline"));
          else get().fail(error);
          throw error;
        }
      },

      query(target, op, args) {
        const socket = connection();
        return socket
          ? socket.call(target, op, args)
          : Promise.reject(offline());
      },

      notify(text) {
        const id = ++noticeSeq;
        set({ notices: [...get().notices, { id, text }].slice(-3) });
        setTimeout(() => get().dismiss(id), NOTICE_MS);
      },

      fail(error) {
        const message = error instanceof Error ? error.message : String(error);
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
            // Private mode: the choice lasts until the page closes.
          }
        }
        set({ locale, t: translator(locale) });
        document.documentElement.lang = locale;
      },

      watch: (channel, topic, listener) =>
        topics.watch(channel, topic, listener),

      watchEvents(listener) {
        eventListeners.add(listener);
        return () => void eventListeners.delete(listener);
      },

      setHidden: (hidden) => topics.setHidden(hidden),

      tick(now = Date.now()) {
        const before = overlays;
        overlays = overlay.expire(before, now);
        if (overlays.length === before.length) return;
        const expired = before
          .filter((o) => !overlays.includes(o))
          .map((o) => o.entityId);
        set({ entities: redrawn(new Set(expired)) });
      },
    };
  });
}
