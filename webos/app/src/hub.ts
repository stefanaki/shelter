// The TV's one hub connection: its status, the hub's locale, and the screen it plays on.
import { createStore, type StoreApi } from "zustand/vanilla";
import type { Locale, ProfileName } from "./api.gen";
import { Connection, type ConnStatus } from "./connection";
import { browserLocale } from "./i18n";
import { ScreenClient } from "./screen";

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

  constructor({ profile, url, makeSocket }: HubOptions) {
    this.screen = new ScreenClient(profile, (msg) => this.connection.send(msg));
    this.connection = new Connection(
      {
        message: (msg) => {
          if (msg.type === "hello") this.state.setState({ locale: msg.locale });
          this.screen.hubMessage(msg);
        },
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
}
