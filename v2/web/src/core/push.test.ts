import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { disablePush, enablePush, keyBytes, pushEnabled, testPush } from "./push";

// RFC 8291's example application server key.
const KEY = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const SUBSCRIPTION = {
  endpoint: "https://push.example/phone",
  expirationTime: null,
  keys: { p256dh: "BCVx", auth: "BTBZ" },
};

let requests: { method: string; path: string; body: unknown }[] = [];
let subscribed = 0;
let current: { endpoint: string; options: { applicationServerKey: ArrayBuffer }; toJSON: () => object; unsubscribe: () => Promise<boolean> } | null;

function browserSubscription() {
  return {
    endpoint: SUBSCRIPTION.endpoint,
    options: { applicationServerKey: keyBytes(KEY).buffer },
    toJSON: () => SUBSCRIPTION,
    unsubscribe: vi.fn(() => {
      current = null;
      return Promise.resolve(true);
    }),
  };
}

beforeEach(() => {
  requests = [];
  subscribed = 0;
  current = null;
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const path = String(input);
    const body: unknown = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ method: init?.method ?? "GET", path, body });
    if (path === "/api/notify/subscriptions") {
      return Promise.resolve(Response.json({ public_key: KEY, subscribed }));
    }
    if (path === "/api/notify/subscribe") subscribed = 1;
    if (path === "/api/notify/unsubscribe") subscribed = 0;
    if (path === "/api/notify/test") return Promise.resolve(Response.json({ delivered: subscribed }));
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  const pushManager = {
    getSubscription: () => Promise.resolve(current),
    subscribe: vi.fn(() => Promise.resolve((current = browserSubscription()))),
  };
  const registration = { pushManager };
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { permission: "granted", requestPermission: () => Promise.resolve("granted") });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      register: () => Promise.resolve(registration),
      ready: Promise.resolve(registration),
      getRegistration: () => Promise.resolve(registration),
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("the hub's base64url key becomes the 65 bytes of a P-256 point", () => {
  const key = keyBytes(KEY);
  expect(key.length).toBe(65);
  expect(key[0]).toBe(4);
  expect(Array.from(key.slice(1, 4))).toEqual([0xfe, 0x33, 0xf4]);
});

test("a device subscribes with the hub's key through the notify plugin's routes", async () => {
  expect(await pushEnabled()).toBe(false);

  expect(await enablePush()).toBe("ok");

  expect(requests).toContainEqual({ method: "POST", path: "/api/notify/subscribe", body: SUBSCRIPTION });
  expect(await pushEnabled()).toBe(true);
  expect(await testPush("Hello")).toEqual({ delivered: 1 });
  expect(requests).toContainEqual({ method: "POST", path: "/api/notify/test", body: { message: "Hello" } });
});

test("switching push off unsubscribes at the hub, then in the browser", async () => {
  await enablePush();

  await disablePush();

  expect(requests).toContainEqual({
    method: "POST",
    path: "/api/notify/unsubscribe",
    body: { endpoint: SUBSCRIPTION.endpoint },
  });
  expect(current).toBeNull();
  expect(await pushEnabled()).toBe(false);
});
