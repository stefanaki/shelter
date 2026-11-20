// The app's one hub connection and store.
import { provideHost } from "@shelter/sdk";
import { createAgentStore } from "./agent";
import type { PairRequestOut } from "@shelter/sdk";
import { Connection } from "./connection";
import { http, info } from "@shelter/sdk";
import { isLocale } from "./i18n";
import { ScreenClient, type ScreenProfile } from "./screen";
import { speak, stopSpeaking } from "./speech";
import { createHubStore, savedLocale } from "./store";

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

export function startHub(opts: { screen?: ScreenProfile } = {}): void {
  if (started) return;
  started = true;
  const profile = opts.screen;
  if (profile) screen = new ScreenClient((msg) => connection?.send(msg));
  const store = useHub.getState();
  store.setLocale(savedLocale() ?? "en");
  void info()
    .then((i) => {
      if (!savedLocale() && isLocale(i.locale)) useHub.getState().setLocale(i.locale);
    })
    .catch(() => undefined);

  connection = new Connection({
    message(msg) {
      useHub.getState().handle(msg);
      screen?.handle(msg);
      if (msg.type === "agent") useAgent.getState().handle(msg);
      if (msg.type === "hello") {
        if (profile) screen?.hello(profile);
        if (msg.client.role === "owner") void refreshPending();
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
  document.addEventListener("visibilitychange", () => {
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

export async function refreshPending(): Promise<void> {
  try {
    useHub.getState().setPending(await http.get<PairRequestOut[]>("/api/pair/pending"));
  } catch {
    /* not an owner, or offline */
  }
}
