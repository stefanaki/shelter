import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Connection, type ConnStatus, type HubMessage } from "./connection";
import { fakeSockets, last, type FakeSocket } from "./testing";

let sockets: FakeSocket[];
let statuses: ConnStatus[];
let messages: HubMessage[];
let conn: Connection;

beforeEach(() => {
  vi.useFakeTimers();
  statuses = [];
  messages = [];
  const fake = fakeSockets();
  sockets = fake.sockets;
  conn = new Connection(
    { message: (m) => messages.push(m), status: (s) => statuses.push(s) },
    "ws://hub/api/ws",
    fake.makeSocket,
  );
});
afterEach(() => {
  conn.stop();
  vi.useRealTimers();
});

/** A socket whose connection died while the TV slept: no pong, and close() never fires `close`. */
function zombify(s: FakeSocket) {
  s.silent = true;
  s.close = () => {
    s.readyState = 2;
  };
}

test("sends while open, and says so", () => {
  conn.start();
  expect(conn.send({ type: "channel", channel: "screen" })).toBe(false);
  sockets[0]!.open();
  expect(conn.send({ type: "channel", channel: "screen" })).toBe(true);
  expect(sockets[0]!.messages()).toEqual([
    { type: "channel", channel: "screen" },
  ]);
});

test("reconnects with backoff", () => {
  conn.start();
  sockets[0]!.open();
  sockets[0]!.close();
  expect(statuses).toEqual(["connecting", "online", "offline"]);
  vi.advanceTimersByTime(999);
  expect(sockets).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(sockets).toHaveLength(2);
});

test("stops on 4401 (not paired) until started again", () => {
  conn.start();
  sockets[0]!.close(4401);
  vi.advanceTimersByTime(60_000);
  expect(sockets).toHaveLength(1);
  expect(last(statuses)).toBe("unpaired");
  conn.start();
  expect(sockets).toHaveLength(2);
});

test("a socket that answers its pings stays", () => {
  conn.start();
  sockets[0]!.open();
  vi.advanceTimersByTime(120_000);
  expect(sockets).toHaveLength(1);
  expect(last(statuses)).toBe("online");
});

test("a missed pong reconnects without waiting for the dead socket's close event", () => {
  conn.start();
  sockets[0]!.open();
  zombify(sockets[0]!);
  vi.advanceTimersByTime(25_000 + 10_000 + 1);
  expect(last(statuses)).toBe("offline");
  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(2);
});

test("waking up pings a socket that looks open and replaces it if it doesn't answer", () => {
  conn.start();
  sockets[0]!.open();
  zombify(sockets[0]!);
  conn.nudge();
  expect(last(sockets[0]!.messages())).toEqual({
    type: "channel",
    channel: "ping",
  });
  vi.advanceTimersByTime(4_001);
  expect(last(statuses)).toBe("offline");
  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(2);
});

test("waking up replaces a socket stuck closing, right away", () => {
  conn.start();
  sockets[0]!.open();
  sockets[0]!.readyState = 2;
  conn.nudge();
  expect(sockets).toHaveLength(2);
  sockets[1]!.open();
  expect(last(statuses)).toBe("online");
});

test("a connection attempt that hangs is given up quickly, then with more patience", () => {
  conn.start();
  vi.advanceTimersByTime(3_001);
  expect(statuses).toEqual(["connecting", "offline"]);
  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(2);
  vi.advanceTimersByTime(5_000);
  expect(last(statuses)).toBe("connecting"); // the second try waits 6 s
  vi.advanceTimersByTime(1_001);
  expect(last(statuses)).toBe("offline");
});

test("the ping's answer is not passed on; other messages are", () => {
  conn.start();
  sockets[0]!.open();
  sockets[0]!.receive({ type: "channel", channel: "ping" });
  sockets[0]!.receive({
    type: "channel",
    channel: "screen",
    player: "screen.tv",
  });
  expect(messages).toEqual([
    { type: "channel", channel: "screen", player: "screen.tv" },
  ]);
});
