import { provideHost, type ChannelMessage } from "@shelter/sdk";
import { retryFailedPluginUis } from "../host/loader";
import { mediaConnection, ScreenClient } from "../player/screen";
import { agentChannel, createAgentStore } from "./agent";
import type { AgentMessage } from "./agent.gen";
import { Connection } from "./connection";
import { browserLocale } from "./i18n";
import { speak, stopSpeaking } from "./speech";
import {
  createHubStore,
  PAIRING_CHANNEL,
  savedLocale,
  type HubSocket,
} from "./store";

let connection: Connection | null = null;
let fakeSocket: HubSocket | null = null;

export const useHub = createHubStore(() => fakeSocket ?? connection);
// Plugin UIs read entities and call operations through the SDK, which reads this store.
provideHost(useHub);

export const useAgent = createAgentStore({
  send: (message) => (fakeSocket ?? connection)?.send(message) ?? false,
  locale: () => useHub.getState().locale,
  speak,
  stopSpeaking,
});
export const screenClient = new ScreenClient(
  (message) => void (fakeSocket ?? connection)?.send(message),
);

useHub.subscribe((state, prev) => {
  if (!state.synced) return;
  if (prev.synced && state.connections === prev.connections) return;
  useAgent.getState().setConnections(state.connections);
  screenClient.setConnection(mediaConnection(state.connections));
});

let started = false;
const openPairing: ChannelMessage = {
  type: "channel",
  channel: PAIRING_CHANNEL,
};

export function startHub(): void {
  if (started) return;
  started = true;
  // Until the hub says which locale it runs in; a choice made on this device wins.
  useHub.getState().setLocale(savedLocale() ?? browserLocale());

  connection = new Connection({
    message(message) {
      useHub.getState().handle(message);
      screenClient.hubMessage(message);
      if (message.type === "hello") {
        if (!savedLocale()) useHub.getState().setLocale(message.locale);
        if (message.client.role === "owner") connection?.send(openPairing);
        useAgent.getState().connected();
      } else if (
        message.type === "channel" &&
        message.channel === agentChannel(useAgent.getState().connection)
      ) {
        useAgent
          .getState()
          .handle(message as ChannelMessage & AgentMessage, message.id);
      }
    },
    status: (status) => {
      if (status === "online") {
        retryFailedPluginUis();
      } else {
        useAgent.getState().disconnected();
        screenClient.disconnected();
      }
      useHub.getState().setStatus(status);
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
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) connection?.nudge();
  });
}

export function useConnectionForTests(fake: HubSocket | null): void {
  fakeSocket = fake;
}

export function reconnect(): void {
  connection?.start();
}
