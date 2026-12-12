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
import * as overlay from "@shelter/sdk/overlays";
import type { Connection, ConnStatus } from "./connection";
import { translator, type Translate } from "./i18n";
import { TopicWatches } from "./topics";
import { shownPages, type ShownPage } from "./view";

export interface Notice {
  id: number;
  text: string;
}

export interface HubState extends HostState {
  status: ConnStatus;
  everOnline: boolean;
  synced: boolean;
  connections: ConnectionOut[];
  /** Each plugin's UI bundle by plugin, in the hub's order of its connections; null for a
   * plugin without one. */
  uis: Record<string, UiOut | null>;
  pages: ShownPage[];
  pending: PendingOut[] | null;
  notices: Notice[];
  t: Translate;
}

interface HubActions {
  handle(message: HubMessage): void;
  setStatus(status: ConnStatus): void;
  fail(error: unknown): void;
  dismiss(id: number): void;
  setLocale(locale: Locale, remember?: boolean): void;
  tick(now?: number): void;
  setHidden(hidden: boolean): void;
}

type Store = HubState & HubActions;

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
    const redrawn = (
      ids: Iterable<string>,
      base: Record<string, Entity> = get().entities,
    ): Record<string, Entity> => {
      const entities = { ...base };
      for (const id of ids) {
        const entity = raw[id];
        if (entity)
          entities[id] = overlay.overlaid(
            { ...entity, state: states[id] ?? null },
            overlays,
          );
        else delete entities[id];
      }
      return entities;
    };

    const viewOf = (connections: ConnectionOut[]) => ({
      connections,
      uis: uisOf(connections),
      pages: shownPages(connections, get().client?.role ?? null),
    });

    const keepKnownStates = () => {
      states = Object.fromEntries(
        Object.entries(states).filter(([id]) => id in raw),
      );
      overlays = overlays.filter((o) => o.change.entityId in raw);
      for (const entity of Object.values(raw))
        overlays = overlay.onEntity(overlays, entity.id, entity.name);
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
      online: false,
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
            overlays = overlay.onState(overlays, message.id, message.value);
            set({ entities: redrawn([message.id]) });
            break;
          case "event":
            for (const listener of eventListeners) {
              try {
                listener(message);
              } catch (err) {
                console.error("event listener failed", err);
              }
            }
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
        const online = status === "online";
        set(online ? { status, online, everOnline: true } : { status, online });
      },

      async call(target, op, args, options = {}) {
        const { optimistic, confirmed = false, quiet = false } = options;
        const callId = ++callSeq;
        const settle = (ok: boolean) => {
          if (!optimistic) return;
          overlays = overlay.onResult(overlays, callId, ok, Date.now());
          set({ entities: redrawn([optimistic.entityId]) });
        };
        if (optimistic) {
          overlays = overlay.add(overlays, {
            callId,
            change: optimistic,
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
          if (quiet) throw error;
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
          .map((o) => o.change.entityId);
        set({ entities: redrawn(new Set(expired)) });
      },
    };
  });
}
