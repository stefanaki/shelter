import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test } from "vitest";
import { useEntities, useEvent, useTopic } from "./hooks";
import { routeUrl } from "./routes";
import { Card, Detail, entity, fakeHost } from "./testing";
import type { PluginUi } from "./plugin-ui";
import type { EventMessage } from "./wire.gen";

const PLAYER = entity("spotify.pc", ["spotify.player", "media.player"], { state: "playing" });
const TV = entity("lgtv.tv", ["lgtv.tv", "media.player"], { state: "idle" });
const LAMP = entity("tapo.lamp", "tapo.light", { on: true });

function Names({ type, connection }: { type?: string; connection?: string }) {
  const found = useEntities({ type, connection });
  return <p>{found.map((e) => e.id).join(" ") || "none"}</p>;
}

test("entities of a type include those of the types below it, in the hub's order", () => {
  fakeHost([PLAYER, LAMP, TV]);
  render(<Names type="media.player" />);
  expect(screen.getByText("spotify.pc lgtv.tv")).toBeTruthy();
});

test("entities of a connection", () => {
  fakeHost([PLAYER, LAMP, TV]);
  render(<Names connection="tapo" />);
  expect(screen.getByText("tapo.lamp")).toBeTruthy();
});

function Presses({ entity }: { entity: string | null }) {
  const [seen, setSeen] = useStateList<EventMessage>();
  useEvent(entity, (event) => setSeen(event));
  return <p>{seen.map((e) => `${e.event}:${String(e.data.clicks)}`).join(" ") || "none"}</p>;
}

test("an entity's events reach its watcher, and no other entity's do", () => {
  const host = fakeHost([LAMP]);
  render(<Presses entity="demo.button" />);
  act(() => {
    host.emit("demo.button", "demo.pressed", { clicks: 2 });
    host.emit("demo.other", "demo.pressed", { clicks: 1 });
  });
  expect(screen.getByText("demo.pressed:2")).toBeTruthy();
});

test("no events arrive while the entity is unset", () => {
  const host = fakeHost();
  render(<Presses entity={null} />);
  act(() => host.emit("demo.button", "demo.pressed", { clicks: 2 }));
  expect(screen.getByText("none")).toBeTruthy();
});

function Frames({ topic }: { topic: string | null }) {
  const [seen, setSeen] = useStateList<number>();
  useTopic("spotify.spectrum", topic, (message) => setSeen(Number(message.level)));
  return <p>{seen.join(" ") || "none"}</p>;
}

test("a topic is watched while it is set, and its messages arrive", () => {
  const host = fakeHost();
  const { rerender, unmount } = render(<Frames topic={null} />);
  expect(host.watched()).toEqual([]);

  rerender(<Frames topic="pc" />);
  expect(host.watched()).toEqual(["spotify.spectrum pc"]);
  act(() => host.publish("spotify.spectrum", "pc", { level: 7 }));
  expect(screen.getByText("7")).toBeTruthy();

  unmount();
  expect(host.watched()).toEqual([]);
});

test("a route's URL encodes each segment and adds its query", () => {
  expect(routeUrl("jellyfin", "image/a b/c", { w: 320 })).toBe("/c/jellyfin/image/a%20b/c?w=320");
  expect(routeUrl("news", "feed")).toBe("/c/news/feed");
});

const UI: PluginUi = {
  entities: {
    "media.player": { card: () => <p>a player</p> },
    "spotify.player": { sizes: { min: [2, 1], default: [3, 2], max: [4, 4] }, card: ({ size }) => <p>spotify {size.w}x{size.h}</p>, detail: () => <p>spotify detail</p> },
  },
};

test("an entity is drawn by the entry of its first type that the UI registers", () => {
  fakeHost([PLAYER, TV]);
  render(
    <>
      <Card ui={UI} id="spotify.pc" size="min" />
      <Card ui={UI} id="lgtv.tv" />
      <Detail ui={UI} id="spotify.pc" />
      <Detail ui={UI} id="lgtv.tv" />
    </>,
  );
  expect(screen.getByText("spotify 2x1")).toBeTruthy();
  expect(screen.getByText("a player")).toBeTruthy();
  expect(screen.getAllByText(/detail/)).toHaveLength(1);
});


/** A list in state that each call adds to. */
function useStateList<T>(): [T[], (item: T) => void] {
  const [items, setItems] = useState<T[]>([]);
  return [items, (item) => setItems((list) => [...list, item])];
}
