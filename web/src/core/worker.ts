// The service worker (/sw.js, built by scripts/pwa.mjs): it makes the shell installable,
// opens it when the hub is out of reach, and shows push notifications.

/** Registers the worker where the browser allows one: a secure origin. */
export function registerWorker(): void {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
    console.warn("service worker not registered", error);
  });
}
