import { fakeHost } from "@shelter/sdk/testing";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  disablePush,
  enablePush,
  keyBytes,
  notifyConnection,
  pushEnabled,
  testPush,
} from "./push";
import { connection } from "./testing";

// RFC 8291's example application server key.
const KEY =
  "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const SUBSCRIPTION = {
  endpoint: "https://push.example/phone",
  expirationTime: null,
  keys: { p256dh: "BCVx", auth: "BTBZ" },
};

let calls: { target: string; op: string; args: object }[] = [];
let subscribed = 0;
let current: {
  endpoint: string;
  options: { applicationServerKey: ArrayBuffer };
  toJSON: () => object;
  unsubscribe: () => Promise<boolean>;
} | null;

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
  calls = [];
  subscribed = 0;
  current = null;
  fakeHost([], {
    answer(target, op, args) {
      calls.push({ target, op, args });
      if (op === "notify.key") return { public_key: KEY, subscribed };
      if (op === "notify.subscribe") subscribed = 1;
      if (op === "notify.unsubscribe") subscribed = 0;
      if (op === "notify.test") return { delivered: subscribed };
      return null;
    },
  });
  const pushManager = {
    getSubscription: () => Promise.resolve(current),
    subscribe: vi.fn(() => Promise.resolve((current = browserSubscription()))),
  };
  const registration = { pushManager };
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", {
    permission: "granted",
    requestPermission: () => Promise.resolve("granted"),
  });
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

test("push goes through the first running notify connection", () => {
  const notify = [
    connection("notify_old", { plugin: "notify", status: "stopped" }),
    connection("notify", { plugin: "notify" }),
  ];

  expect(notifyConnection([connection("tapo"), ...notify])).toBe("notify");
  expect(notifyConnection([connection("tapo"), notify[0]!])).toBeNull();
});

test("a device subscribes with the hub's key through the notify connection's operations", async () => {
  expect(await pushEnabled("notify")).toBe(false);

  expect(await enablePush("notify")).toBe("ok");

  expect(calls).toContainEqual({
    target: "notify",
    op: "notify.subscribe",
    args: { endpoint: SUBSCRIPTION.endpoint, keys: SUBSCRIPTION.keys },
  });
  expect(await pushEnabled("notify")).toBe(true);
  expect(await testPush("notify", "Hello")).toEqual({ delivered: 1 });
  expect(calls).toContainEqual({
    target: "notify",
    op: "notify.test",
    args: { message: "Hello" },
  });
});

test("switching push off unsubscribes at the hub, then in the browser", async () => {
  await enablePush("notify");

  await disablePush("notify");

  expect(calls).toContainEqual({
    target: "notify",
    op: "notify.unsubscribe",
    args: { endpoint: SUBSCRIPTION.endpoint },
  });
  expect(current).toBeNull();
  expect(await pushEnabled("notify")).toBe(false);
});
