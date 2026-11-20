// Web Push on this device: the service worker (/sw.js) and the subscription the hub's
// `notify` plugin sends to. Needs a secure origin: the tailnet https address, not LAN http.
import type { PushInfo, PushSent, PushTestIn, PushUnsubscribeIn } from "@shelter/sdk";
import { http } from "@shelter/sdk";

export type PushSupport = "ok" | "insecure" | "unsupported";

export function pushSupport(): PushSupport {
  if (!window.isSecureContext) return "insecure";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return "unsupported";
  }
  return "ok";
}

/** The hub's public key (base64url) as the bytes `subscribe` wants. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(b64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

/** This device's subscription, if it has one the hub also knows about. */
export async function pushEnabled(): Promise<boolean> {
  if (pushSupport() !== "ok" || Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return false;
  const info = await http.get<PushInfo>("/api/notify/subscriptions");
  return info.subscribed > 0;
}

/** Ask for permission, subscribe with the hub's key, and tell the hub. */
export async function enablePush(): Promise<"ok" | "denied"> {
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  const { public_key } = await http.get<PushInfo>("/api/notify/subscriptions");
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
  await http.post("/api/notify/subscribe", sub.toJSON());
  return "ok";
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await http.post("/api/notify/unsubscribe", { endpoint: sub.endpoint } satisfies PushUnsubscribeIn);
  await sub.unsubscribe();
}

/** A test notification to this client's devices, with the text it shows. */
export async function testPush(message: string): Promise<PushSent> {
  return http.post<PushSent>("/api/notify/test", { message } satisfies PushTestIn);
}
