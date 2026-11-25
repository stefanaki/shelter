// The hub connection against a socket double: which media connection the TV is the screen
// of, and what it knows of each entity's state.
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  connectionOut,
  fakeHub,
  HELLO,
  request,
  STREAM,
  SYNC,
  type FakeSocket,
} from "./testing";

let hub: ReturnType<typeof fakeHub>["hub"];
let socket: () => FakeSocket;

beforeEach(() => {
  ({ hub, socket } = fakeHub());
  hub.start();
  socket().open();
  socket().receive(HELLO);
});

afterEach(() => hub.screen.ended());

const hellos = () =>
  socket()
    .messages()
    .filter((m) => "profile" in m);

test("the screen's channel is that of the first media connection that runs", () => {
  expect(hellos()).toEqual([]);
  socket().receive({
    ...SYNC,
    connections: [
      connectionOut("old", "media", "stopped"),
      connectionOut("lights", "tapo"),
      ...SYNC.connections,
    ],
  });
  expect(hellos()).toEqual([
    { type: "channel", channel: "media.screen", profile: "webos22" },
  ]);
});

test("a media connection that stops ends what plays; one that starts gets a hello", () => {
  socket().receive(SYNC);
  socket().receive(request(1, "play", { stream: STREAM }));
  expect(hub.screen.state.getState().playing).not.toBeNull();

  socket().receive({
    type: "connection",
    id: "media",
    connection: connectionOut("media", "media", "stopped"),
    entities: [],
  });
  expect(hub.screen.state.getState().playing).toBeNull();

  socket().receive({
    type: "connection",
    id: "media2",
    connection: connectionOut("media2", "media"),
    entities: [],
  });
  expect(hellos().slice(-1)).toEqual([
    { type: "channel", channel: "media2.screen", profile: "webos22" },
  ]);
});

test("it keeps each entity's last state, and forgets those of a connection sent again", () => {
  socket().receive(SYNC);
  socket().receive({
    type: "state",
    id: "webcam.desk",
    value: { error: "the camera is unplugged" },
    status: "live",
    at: 1,
  });
  expect(hub.stateOf("webcam.desk")).toEqual({
    error: "the camera is unplugged",
  });

  socket().receive({
    type: "connection",
    id: "webcam",
    connection: connectionOut("webcam", "webcam"),
    entities: SYNC.entities,
  });
  expect(hub.stateOf("webcam.desk")).toBeNull();

  socket().receive({
    type: "state",
    id: "webcam.desk",
    value: { error: null },
    status: "live",
    at: 2,
  });
  socket().receive(SYNC);
  expect(hub.stateOf("webcam.desk")).toBeNull();
});
