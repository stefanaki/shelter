// The TV's one hub connection: its status, the hub's locale, the media connection whose
// screen it is, and the state of each entity it may see.
import { createStore, type StoreApi } from "zustand/vanilla";
import type { ProfileName } from "@shelter/media/types";
import type { ConnectionOut, EntityOut, Locale, StateMessage } from "./api.gen";
import { Connection, type ConnStatus, type HubMessage } from "./connection";
import { browserLocale } from "./i18n";
import { ScreenClient } from "./screen";

const MEDIA_PLUGIN = "media";

type StateValue = NonNullable<StateMessage["value"]>;
type StateListener = (value: StateValue | null) => void;

export interface HubState {
  status: ConnStatus;
  locale: Locale;
}

export interface HubOptions {
  profile: ProfileName;
  url?: string;
  makeSocket?: (url: string) => WebSocket;
}

export class Hub {
  readonly state: StoreApi<HubState> = createStore<HubState>()(() => ({
    status: "connecting",
    locale: browserLocale(),
  }));
  readonly screen: ScreenClient;
  private readonly connection: Connection;
  private connections = new Map<string, ConnectionOut>();
  private entities = new Map<string, EntityOut>();
  private states = new Map<string, StateValue>();
  private stateListeners = new Map<string, Set<StateListener>>();

  constructor({ profile, url, makeSocket }: HubOptions) {
    this.screen = new ScreenClient(profile, (msg) => this.connection.send(msg));
    this.connection = new Connection(
      {
        message: (msg) => this.message(msg),
        status: (status) => {
          if (status !== "online") this.screen.disconnected();
          // A film must not start again by itself once the TV is paired again.
          if (status === "unpaired") this.screen.ended();
          this.state.setState({ status });
        },
      },
      url,
      makeSocket,
    );
  }

  /** Connect, and reconnect at once when the TV wakes or the network comes back. */
  start(): void {
    this.connection.start();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") this.connection.nudge();
    });
    window.addEventListener("online", () => this.connection.nudge());
  }

  /** Pairing finished and the cookie is set: connect again. */
  reconnect(): void {
    this.connection.start();
  }

  /** The last state the hub sent of entity `id`, or null. */
  stateOf(id: string): StateValue | null {
    return this.states.get(id) ?? null;
  }

  /** Calls `listener` with each state of entity `id` the hub sends, until the returned
   * function is called. */
  watchState(id: string, listener: StateListener): () => void {
    const listeners = this.stateListeners.get(id) ?? new Set<StateListener>();
    listeners.add(listener);
    this.stateListeners.set(id, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.stateListeners.delete(id);
    };
  }

  private message(msg: HubMessage): void {
    switch (msg.type) {
      case "hello":
        this.state.setState({ locale: msg.locale });
        break;
      case "sync":
        this.connections = new Map(msg.connections.map((c) => [c.id, c]));
        this.entities = new Map(msg.entities.map((e) => [e.id, e]));
        this.states.clear();
        break;
      case "connection":
        this.replaceConnection(msg.id, msg.connection, msg.entities);
        break;
      case "state":
        if (msg.value === null) this.states.delete(msg.id);
        else this.states.set(msg.id, msg.value);
        for (const listener of this.stateListeners.get(msg.id) ?? [])
          listener(msg.value);
        break;
    }
    this.screen.hubMessage(msg);
    if (msg.type === "sync" || msg.type === "connection")
      this.screen.setConnection(this.mediaConnection());
  }

  private replaceConnection(
    id: string,
    connection: ConnectionOut | null,
    entities: EntityOut[],
  ): void {
    if (connection === null) this.connections.delete(id);
    else this.connections.set(id, connection);
    for (const entity of this.entities.values()) {
      if (entity.connection !== id) continue;
      this.entities.delete(entity.id);
      this.states.delete(entity.id);
    }
    for (const entity of entities) this.entities.set(entity.id, entity);
  }

  /** The media connection whose routes and screen this TV uses: the first one running. */
  private mediaConnection(): string | null {
    for (const c of this.connections.values())
      if (c.plugin === MEDIA_PLUGIN && c.status === "running") return c.id;
    return null;
  }
}
