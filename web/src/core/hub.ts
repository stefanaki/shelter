// The app's one hub connection and store.
import { provideHost, type ChannelMessage } from "@shelter/sdk";
import { Connection } from "./connection";
import { browserLocale } from "./i18n";
import { createHubStore, PAIRING_CHANNEL, savedLocale, type HubSocket } from "./store";

let connection: Connection | null = null;
let fakeSocket: HubSocket | null = null;

export const useHub = createHubStore(() => fakeSocket ?? connection);
// Plugin UIs read entities and call operations through the SDK, which reads this store.
provideHost(useHub);

let started = false;
const openPairing: ChannelMessage = { type: "channel", channel: PAIRING_CHANNEL };

export function startHub(): void {
  if (started) return;
  started = true;
  // Until the hub says which locale it runs in; a choice made on this device wins.
  useHub.getState().setLocale(savedLocale() ?? browserLocale());

  connection = new Connection({
    message(message) {
      useHub.getState().handle(message);
      if (message.type === "hello") {
        if (!savedLocale()) useHub.getState().setLocale(message.locale);
        if (message.client.role === "owner") connection?.send(openPairing);
      }
    },
    status: (status) => useHub.getState().setStatus(status),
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

/** Tests: route calls to a fake socket. */
export function useConnectionForTests(fake: HubSocket | null): void {
  fakeSocket = fake;
}

/** After pairing finished: the cookie is set, connect again. */
export function reconnect(): void {
  connection?.start();
}
