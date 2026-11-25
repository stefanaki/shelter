import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CallFailed, type HubMessage } from "@shelter/sdk";
import { Connection, type ConnStatus } from "./connection";

class FakeSocket {
  static OPEN = 1;
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  send(data: string) {
    this.sent.push(data);
  }
  close(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

let sockets: FakeSocket[];
let statuses: ConnStatus[];
let messages: HubMessage[];
let conn: Connection;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
  sockets = [];
  statuses = [];
  messages = [];
  conn = new Connection(
    { message: (m) => messages.push(m), status: (s) => statuses.push(s) },
    "ws://hub/api/ws",
    () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s as unknown as WebSocket;
    },
  );
});
afterEach(() => {
  conn.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("calls resolve with their result", async () => {
  conn.start();
  sockets[0]!.open();
  const p = conn.call("tapo.a", "tapo.light.set", { on: true });
  const sent = JSON.parse(sockets[0]!.sent[0]!) as { id: number };
  expect(sent).toEqual({
    type: "call",
    id: sent.id,
    target: "tapo.a",
    op: "tapo.light.set",
    args: { on: true },
    confirmed: false,
  });
  sockets[0]!.receive({
    type: "result",
    id: sent.id,
    ok: true,
    result: 42,
    error: null,
  });
  await expect(p).resolves.toBe(42);
});

test("failed calls reject with the hub's error code", async () => {
  conn.start();
  sockets[0]!.open();
  const p = conn.call("x", "x.y", {});
  sockets[0]!.receive({
    type: "result",
    id: 1,
    ok: false,
    result: null,
    error: { code: "permission_denied", message: "no" },
  });
  await expect(p).rejects.toMatchObject({ code: "permission_denied" });
});

test("a refusal rejects with the hub's issues", async () => {
  conn.start();
  sockets[0]!.open();
  const p = conn.call("x", "x.y", {});
  const issues = [
    {
      loc: ["level"],
      type: "less_than_equal",
      message: "Input should be less than or equal to 10",
      ctx: { le: 10 },
    },
  ];
  sockets[0]!.receive({
    type: "result",
    id: 1,
    ok: false,
    result: null,
    error: { code: "invalid_arguments", message: "x.y: level", issues },
  });
  const err = await p.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(CallFailed);
  expect(err).toMatchObject({
    code: "invalid_arguments",
    message: "x.y: level",
    issues,
  });
});

test("reconnects with backoff and fails pending calls", async () => {
  conn.start();
  sockets[0]!.open();
  const p = conn.call("x", "x.y", {});
  sockets[0]!.close();
  await expect(p).rejects.toBeInstanceOf(CallFailed);
  expect(statuses).toEqual(["connecting", "online", "offline"]);
  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(2);
});

test("stops on 4401 (not paired)", () => {
  conn.start();
  sockets[0]!.close(4401);
  vi.advanceTimersByTime(60_000);
  expect(sockets).toHaveLength(1);
  expect(statuses.at(-1)).toBe("unpaired");
});

test("a silent socket is dropped after a missed pong", () => {
  conn.start();
  sockets[0]!.open();
  vi.advanceTimersByTime(25_000 + 10_000 + 1);
  expect(statuses).toContain("offline");
});

/** A socket whose connection died while the phone slept: close() never fires `close`. */
function zombify(s: FakeSocket) {
  s.close = () => {
    s.readyState = 2;
  };
}

test("a missed pong reconnects without waiting for the dead socket's close event", async () => {
  conn.start();
  sockets[0]!.open();
  zombify(sockets[0]!);
  const p = conn.call("x", "x.y", {});
  vi.advanceTimersByTime(25_000 + 10_000 + 1);
  await expect(p).rejects.toMatchObject({ code: "offline" });
  expect(statuses.at(-1)).toBe("offline");
  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(2);
});

test("waking up pings a socket that looks open and replaces it if it doesn't answer", () => {
  conn.start();
  sockets[0]!.open();
  zombify(sockets[0]!);
  conn.nudge();
  expect(JSON.parse(sockets[0]!.sent.at(-1)!)).toEqual({
    type: "channel",
    channel: "ping",
  });
  vi.advanceTimersByTime(4_001);
  expect(statuses.at(-1)).toBe("offline");
  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(2);
});

test("waking up keeps a socket that answers the ping", () => {
  conn.start();
  sockets[0]!.open();
  conn.nudge();
  sockets[0]!.receive({ type: "channel", channel: "ping" });
  vi.advanceTimersByTime(5_000);
  expect(sockets).toHaveLength(1);
  expect(statuses.at(-1)).toBe("online");
});

test("waking up replaces a socket stuck closing, right away", () => {
  conn.start();
  sockets[0]!.open();
  sockets[0]!.readyState = 2;
  conn.nudge();
  expect(sockets).toHaveLength(2);
  sockets[1]!.open();
  expect(statuses.at(-1)).toBe("online");
});

test("a connection attempt that hangs is given up quickly, then with more patience", () => {
  conn.start();
  vi.advanceTimersByTime(3_001);
  expect(statuses).toEqual(["connecting", "offline"]);
  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(2);
  vi.advanceTimersByTime(5_000);
  expect(statuses.at(-1)).toBe("connecting"); // second try waits 6 s
  vi.advanceTimersByTime(1_001);
  expect(statuses.at(-1)).toBe("offline");
});

test("the ping's answer is not passed on; other messages are", () => {
  conn.start();
  sockets[0]!.open();
  sockets[0]!.receive({ type: "channel", channel: "ping" });
  sockets[0]!.receive({ type: "channel", channel: "pairing", pending: [] });
  expect(messages).toEqual([
    { type: "channel", channel: "pairing", pending: [] },
  ]);
});
