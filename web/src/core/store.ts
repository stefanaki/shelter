// App state: connection status, entities (with optimistic overlays applied), owner info.
// Fed by the WebSocket; components read it through `useHub`.
import { create } from "zustand";
import type {
  ClientOut,
  ConnectionInfoOut,
  EntityOut,
  Page,
  PairRequestOut,
  PluginStatusMsg,
  PluginUiOut,
  ServerMessage,
} from "@shelter/sdk";
import { CallFailed, Connection, type ConnStatus } from "./connection";
import { isLocale, translator, type Locale, type Translate } from "./i18n";
import * as overlay from "./overlay";

export interface Notice {
  id: number;
  text: string;
}

export interface HubState {
  status: ConnStatus;
  everOnline: boolean;
  client: ClientOut | null;
  /** Entities as the UI should show them: hub value + optimistic patches. */
  entities: Record<string, EntityOut>;
  order: string[];
  /** Plugin pages this client may see. */
  pages: Page[];
  /** Plugins' UI modules, by plugin id. */
  uis: Record<string, PluginUiOut | undefined>;
  /** Connections with something this client sees, in the hub's order (home's rows). */
  connections: ConnectionInfoOut[];
  pending: PairRequestOut[];
  plugins: Record<string, PluginStatusMsg>; // by connection id
  notices: Notice[];
  locale: Locale;
  t: Translate;
}

interface Internal {
  raw: Record<string, EntityOut>; // as the hub sent them
  overlays: overlay.Overlay[];
}

export interface HubActions {
  handle(msg: ServerMessage): void;
  setStatus(status: ConnStatus): void;
  /** Run an action; `patch` is applied to the entity's value until the hub confirms. */
  call(
    action: string,
    args: Record<string, unknown>,
    optimistic?: { entityId: string; patch: overlay.Patch },
  ): Promise<unknown>;
  setPending(pending: PairRequestOut[]): void;
  notify(text: string): void;
  /** Tell the person something they asked for didn't work, and why. */
  fail(err: unknown): void;
  dismiss(id: number): void;
  setLocale(locale: Locale, remember?: boolean): void;
  tick(now?: number): void;
}

export type Store = HubState & HubActions & Internal;

const LOCALE_KEY = "shelter.locale";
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
      mine.length && e.state
        ? { ...e, state: { ...e.state, value: overlay.apply(e.state.value, mine, id) } }
        : e;
  }
  return out;
}

export function createHubStore(conn: () => Connection | null) {
  return create<Store>()((set, get) => {
    // Recompute the shown entities for some ids after raw or overlays changed.
    const refresh = (
      raw: Record<string, EntityOut>,
      overlays: overlay.Overlay[],
      ids: Iterable<string>,
    ) => set({ raw, overlays, entities: withOverlays(raw, overlays, ids, get().entities) });

    return {
      status: "connecting",
      everOnline: false,
      client: null,
      entities: {},
      order: [],
      pages: [],
      uis: {},
      connections: [],
      pending: [],
      plugins: {},
      notices: [],
      locale: "en",
      t: translator("en"),
      raw: {},
      overlays: [],

      handle(msg) {
        switch (msg.type) {
          case "hello":
            set({ client: msg.client });
            break;
          case "snapshot": {
            const raw: Record<string, EntityOut> = {};
            for (const e of msg.entities) raw[e.id] = e;
            const overlays = get().overlays.filter((o) => o.entityId in raw);
            set({
              raw,
              overlays,
              order: msg.entities.map((e) => e.id),
              pages: msg.pages,
              uis: msg.plugins,
              connections: msg.connections,
              entities: withOverlays(raw, overlays, Object.keys(raw), {}),
            });
            break;
          }
          case "state": {
            const old = get().raw[msg.entity_id];
            if (!old) break;
            const raw = { ...get().raw, [msg.entity_id]: { ...old, state: msg.state } };
            refresh(raw, overlay.onState(get().overlays, msg.entity_id), [msg.entity_id]);
            break;
          }
          case "plugin_status":
            set({ plugins: { ...get().plugins, [msg.connection]: msg } });
            break;
          case "pairing_requested":
            set({ pending: msg.pending });
            break;
          default:
            break;
        }
      },

      setStatus(status) {
        set(status === "online" ? { status, everOnline: true } : { status });
      },

      async call(action, args, optimistic) {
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
          const result = await c.call(action, args);
          settle(true);
          return result;
        } catch (err) {
          settle(false);
          if (err instanceof CallFailed && err.code === "offline") get().notify(get().t("error.offline"));
          else get().fail(err);
          throw err;
        }
      },

      setPending(pending) {
        set({ pending });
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
