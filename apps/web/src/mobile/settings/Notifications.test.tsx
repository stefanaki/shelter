import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useConnectionForTests, useHub } from "../../core/hub";
import { keyBytes } from "../../core/push";
import { connection } from "../../core/testing";
import { Settings } from "./Settings";

const ME = {
  id: "c1",
  name: "phone",
  role: "owner" as const,
  created_at: 1,
  last_seen_at: null,
};
// RFC 8291's example application server key.
const KEY =
  "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const SUBSCRIPTION = {
  endpoint: "https://push.example/phone",
  expirationTime: null,
  keys: { p256dh: "BCVx", auth: "BTBZ" },
};
const NOTIFY = connection("notify_home", { plugin: "notify" });

let calls: { target: string; op: string; args: object }[] = [];
let subscribed = 0;
let current: object | null = null;

function answer(op: string): unknown {
  if (op === "clients.list") return [ME];
  if (op === "notify.key") return { public_key: KEY, subscribed };
  if (op === "notify.subscribe") subscribed = 1;
  if (op === "notify.unsubscribe") subscribed = 0;
  if (op === "notify.test") return { delivered: subscribed };
  return null;
}

/** A browser that can take push: a secure context, a service worker and permission. */
function securePush() {
  const subscription = {
    endpoint: SUBSCRIPTION.endpoint,
    options: { applicationServerKey: keyBytes(KEY).buffer },
    toJSON: () => SUBSCRIPTION,
    unsubscribe: () => {
      current = null;
      return Promise.resolve(true);
    },
  };
  const registration = {
    pushManager: {
      getSubscription: () => Promise.resolve(current),
      subscribe: () => Promise.resolve((current = subscription)),
    },
  };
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
}

beforeEach(() => {
  calls = [];
  subscribed = 0;
  current = null;
  useConnectionForTests({
    call: (target: string, op: string, args: object) => {
      calls.push({ target, op, args });
      return Promise.resolve(answer(op));
    },
    send: () => true,
  });
  useHub.getState().setLocale("en");
  useHub.getState().setStatus("online");
  useHub.setState({
    client: ME,
    pending: [],
    notices: [],
    connections: [NOTIFY],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  useConnectionForTests(null);
  location.hash = "";
});

const pushCalls = () => calls.filter((c) => c.op.startsWith("notify."));

test("the push section shows only while a notify connection runs", async () => {
  useHub.setState({
    connections: [
      connection("notify_home", { plugin: "notify", status: "stopped" }),
    ],
  });
  render(<Settings tab="devices" />);
  expect(await screen.findByText("phone")).toBeTruthy();
  expect(screen.queryByText("Notifications")).toBeNull();
});

test("push on plain http says it needs the https address", async () => {
  render(<Settings tab="devices" />);
  expect(await screen.findByText(/need the hub's https address/)).toBeTruthy();
  expect(pushCalls()).toEqual([]);
});

test("the switch subscribes this device on the notify connection, and a test is sent", async () => {
  securePush();
  render(<Settings tab="devices" />);
  const toggle = await screen.findByRole("switch", { name: "On this phone" });
  await waitFor(() => expect(toggle.hasAttribute("disabled")).toBe(false));

  fireEvent.click(toggle);

  await waitFor(() =>
    expect(pushCalls()).toContainEqual({
      target: "notify_home",
      op: "notify.subscribe",
      args: { endpoint: SUBSCRIPTION.endpoint, keys: SUBSCRIPTION.keys },
    }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Send a test" }));
  await waitFor(() =>
    expect(pushCalls()).toContainEqual({
      target: "notify_home",
      op: "notify.test",
      args: { message: "Test: notifications work." },
    }),
  );
  await waitFor(() =>
    expect(useHub.getState().notices.map((n) => n.text)).toContain(
      "Sent. It should show in a moment.",
    ),
  );
});

test("switching push off unsubscribes this device", async () => {
  securePush();
  subscribed = 1;
  current = {
    endpoint: SUBSCRIPTION.endpoint,
    unsubscribe: () => Promise.resolve(true),
  };
  render(<Settings tab="devices" />);
  const toggle = await screen.findByRole("switch", { name: "On this phone" });
  await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));

  fireEvent.click(toggle);

  await waitFor(() =>
    expect(pushCalls()).toContainEqual({
      target: "notify_home",
      op: "notify.unsubscribe",
      args: { endpoint: SUBSCRIPTION.endpoint },
    }),
  );
  await waitFor(() =>
    expect(toggle.getAttribute("aria-checked")).toBe("false"),
  );
});
