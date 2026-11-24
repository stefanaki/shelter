// Web Push on this device: the service worker (/sw.js) and the subscription a `notify`
// connection sends to, through that connection's operations. Needs a secure origin: the
// tailnet https address, not LAN http.
import { hostState, operations, type ConnectionOut } from "@shelter/sdk";
import type { NotifyOperations, PushInfo, PushSent } from "./notify.gen";

const notify = operations<NotifyOperations>();

export type PushSupport = "ok" | "insecure" | "unsupported";

export function pushSupport(): PushSupport {
  if (!window.isSecureContext) return "insecure";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return "unsupported";
  }
  return "ok";
}

/** The notify connection that sends this device's notifications: the first one running. */
export function notifyConnection(connections: ConnectionOut[]): string | null {
  return connections.find((c) => c.plugin === "notify" && c.status === "running")?.id ?? null;
}

/** The hub's public key (base64url) as the bytes `subscribe` wants. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(b64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function pushInfo(connection: string): Promise<PushInfo> {
  return hostState().query(connection, "notify.key", {}) as Promise<PushInfo>;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

/** This device's subscription, if it has one the connection also knows about. */
export async function pushEnabled(connection: string): Promise<boolean> {
  if (pushSupport() !== "ok" || Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return false;
  const info = await pushInfo(connection);
  return info.subscribed > 0;
}

/** Ask for permission, subscribe with the hub's key, and tell the connection. */
export async function enablePush(connection: string): Promise<"ok" | "denied"> {
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  const { public_key } = await pushInfo(connection);
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  const key = keyBytes(public_key);
  const same =
    sub?.options.applicationServerKey &&
    new Uint8Array(sub.options.applicationServerKey).join() === key.join();
  if (sub && !same) {
    await sub.unsubscribe(); // made for another key (the hub's was replaced)
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = sub.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error("the browser gave no push keys");
  await notify.call(connection, "notify.subscribe", { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } });
  return "ok";
}

export async function disablePush(connection: string): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await notify.call(connection, "notify.unsubscribe", { endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/** A test notification to this client's devices, with the text it shows. */
export function testPush(connection: string, message: string): Promise<PushSent> {
  return notify.call(connection, "notify.test", { message });
}
