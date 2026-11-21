// The app's one hub connection and store.
import { provideHost, type AgentMessage, type ChannelMsg } from "@shelter/sdk";
import { AGENT_CHANNEL, createAgentStore } from "./agent";
import { Connection } from "./connection";
import { browserLocale } from "./i18n";
import { ScreenClient, type ScreenProfile } from "./screen";
import { speak, stopSpeaking } from "./speech";
import { createHubStore, PAIRING_CHANNEL, savedLocale } from "./store";

let connection: Connection | null = null;

/** Set when this client plays media for the hub (the TV renderer). */
export let screen: ScreenClient | null = null;

export const useHub = createHubStore(() => connection);
// Plugin UIs read entities and run actions through the SDK, which reads this store.
provideHost(useHub);

/** The conversation with the assistant (phone). */
export const useAgent = createAgentStore({
  send: (msg) => connection?.send(msg) ?? false,
  locale: () => useHub.getState().locale,
  speak,
  stopSpeaking,
});

let started = false;
const openPairing: ChannelMsg = { type: "channel", channel: PAIRING_CHANNEL };

export function startHub(opts: { screen?: ScreenProfile } = {}): void {
  if (started) return;
  started = true;
  const profile = opts.screen;
  if (profile) screen = new ScreenClient(profile, (msg) => connection?.send(msg));
  // Until the hub says which locale it runs in; a choice made on this device wins.
  useHub.getState().setLocale(savedLocale() ?? browserLocale());

  connection = new Connection({
    message(msg) {
      useHub.getState().handle(msg);
      screen?.hubMessage(msg);
      if (msg.type === "hello") {
        if (!savedLocale()) useHub.getState().setLocale(msg.locale);
        if (msg.client.role === "owner") connection?.send(openPairing);
        useAgent.getState().connected();
      } else if (msg.type === "channel" && msg.channel === AGENT_CHANNEL) {
        useAgent.getState().handle(msg as ChannelMsg & AgentMessage);
      }
    },
    status: (s) => {
      if (s !== "online") {
        screen?.disconnected();
        useAgent.getState().disconnected();
      }
      useHub.getState().setStatus(s);
    },
  });
  connection.start();
  setInterval(() => useHub.getState().tick(), 1000);
  useHub.getState().setHidden(document.visibilityState === "hidden");
  document.addEventListener("visibilitychange", () => {
    useHub.getState().setHidden(document.visibilityState === "hidden");
    if (document.visibilityState === "visible") connection?.nudge();
  });
  // Back online after a network change, or restored from the back/forward cache.
  window.addEventListener("online", () => connection?.nudge());
  window.addEventListener("pageshow", (ev) => {
    if (ev.persisted) connection?.nudge();
  });
}

/** Tests: act as a screen without a socket. */
export function useScreenClientForTests(client: ScreenClient | null): void {
  screen = client;
}

/** Tests: route calls to a fake connection. */
export function useConnectionForTests(conn: Connection | null): void {
  connection = conn;
}

/** After pairing finished: the cookie is set, connect again. */
export function reconnect(): void {
  connection?.start();
}
