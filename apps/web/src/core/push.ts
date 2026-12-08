import { operations, type ConnectionOut } from "@shelter/sdk";
import type { NotifyOperations, PushSent } from "./notify.gen";

const notify = operations<NotifyOperations>();

type PushSupport = "ok" | "insecure" | "unsupported";

export function pushSupport(): PushSupport {
  if (!window.isSecureContext) return "insecure";
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return "unsupported";
  }
  return "ok";
}

export function notifyConnection(connections: ConnectionOut[]): string | null {
  return (
    connections.find((c) => c.plugin === "notify" && c.status === "running")
      ?.id ?? null
  );
}

export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 =
    base64url.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(b64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

export async function pushEnabled(connection: string): Promise<boolean> {
  if (pushSupport() !== "ok" || Notification.permission !== "granted")
    return false;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return false;
  const info = await notify.query(connection, "notify.key", {});
  return info.subscribed > 0;
}

export async function enablePush(connection: string): Promise<"ok" | "denied"> {
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  const { public_key } = await notify.query(connection, "notify.key", {});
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
  sub ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  const { endpoint, keys } = sub.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth)
    throw new Error("the browser gave no push keys");
  await notify.call(connection, "notify.subscribe", {
    endpoint,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
  });
  return "ok";
}

export async function disablePush(connection: string): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await notify.call(connection, "notify.unsubscribe", {
    endpoint: sub.endpoint,
  });
  await sub.unsubscribe();
}

export function testPush(
  connection: string,
  message: string,
): Promise<PushSent> {
  return notify.call(connection, "notify.test", { message });
}
