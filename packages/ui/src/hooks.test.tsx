import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test } from "vitest";
import { useEntities, useTopic } from "./hooks";
import { entity, fakeHost } from "./testing";

const PLAYER = entity("spotify.pc", ["spotify.player", "media.player"], {
  state: "playing",
});
const TV = entity("lgtv.tv", ["lgtv.tv", "media.player"], { state: "idle" });
const LAMP = entity("tapo.lamp", "tapo.light", { on: true });

/** A list in state that each call adds to. */
function useStateList<T>(): [T[], (item: T) => void] {
  const [items, setItems] = useState<T[]>([]);
  return [items, (item) => setItems((list) => [...list, item])];
}

function Names({ type, connection }: { type?: string; connection?: string }) {
  const found = useEntities({ type, connection });
  return <p>{found.map((e) => e.id).join(" ") || "none"}</p>;
}

test("entities of a type include those of the types below it, in the hub's order", () => {
  fakeHost([PLAYER, LAMP, TV]);
  render(<Names type="media.player" />);
  expect(screen.getByText("spotify.pc lgtv.tv")).toBeTruthy();
});

test("entities by id, in their order, leaving out one this client does not see", () => {
  const host = fakeHost([PLAYER, LAMP, TV]);
  let draws = 0;
  function Ids({ ids }: { ids: readonly string[] }) {
    draws += 1;
    const found = useEntities(ids);
    return <p>{found.map((e) => e.name).join(" ") || "none"}</p>;
  }
  render(<Ids ids={["lgtv.tv", "gone.x", "tapo.lamp"]} />);
  expect(screen.getByText(`${TV.name} ${LAMP.name}`)).toBeTruthy();

  // Another entity's change draws nothing again.
  const before = draws;
  act(() => host.setValue("spotify.pc", { state: "paused" }));
  expect(draws).toBe(before);
  act(() => host.setValue("tapo.lamp", { on: false }));
  expect(draws).toBe(before + 1);
});

test("entities of a connection", () => {
  fakeHost([PLAYER, LAMP, TV]);
  render(<Names connection="tapo" />);
  expect(screen.getByText("tapo.lamp")).toBeTruthy();
});

function Frames({ topic }: { topic: string | null }) {
  const [seen, setSeen] = useStateList<number>();
  useTopic("spotify.spectrum", topic, (message) =>
    setSeen(Number(message.level)),
  );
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
