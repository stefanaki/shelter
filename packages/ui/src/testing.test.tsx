import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { withOptimistic } from "./overlays";
import { call } from "./operations";
import type { PluginUi } from "./plugin-ui";
import {
  Card,
  Detail,
  entity,
  fakeHost,
  fakeScreen,
  isVisuallyHidden,
} from "./testing";

const PLAYER = entity("spotify.pc", ["spotify.player", "media.player"], {
  state: "playing",
});
const TV = entity("lgtv.tv", ["lgtv.tv", "media.player"], { state: "idle" });

const UI: PluginUi = {
  entities: {
    "media.player": { card: () => <p>a player</p> },
    "spotify.player": {
      sizes: { min: [2, 1], default: [3, 2], max: [4, 4] },
      card: ({ size }) => (
        <p>
          spotify {size.w}x{size.h}
        </p>
      ),
      detail: () => <p>spotify detail</p>,
    },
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

test("a later id opens that entity's detail afresh", () => {
  fakeHost([PLAYER, entity("spotify.den", "spotify.player")]);
  const { container, rerender } = render(<Detail ui={UI} id="spotify.pc" />);
  expect(
    container.querySelector("[data-detail]")?.getAttribute("data-detail"),
  ).toBe("spotify.pc");
  rerender(<Detail ui={UI} id="spotify.den" />);
  expect(
    container.querySelector("[data-detail]")?.getAttribute("data-detail"),
  ).toBe("spotify.den");
});

const LOCK = entity("zigbee.lock", "zigbee.device", {
  config: [
    { property: "a", value: 1 },
    { property: "b", value: 2 },
  ],
});

const setItem = (index: number, value: number) =>
  call(
    "zigbee.lock",
    "zigbee.device.set_value",
    { index, value },
    {
      optimistic: {
        entityId: "zigbee.lock",
        item: { key: "config", index, patch: { value } },
      },
    },
  );

test("a call's patch of one item of a list shows over that item alone", () => {
  const host = fakeHost([LOCK]);
  void setItem(1, 20);
  expect(host.entity("zigbee.lock").state?.value).toEqual({
    config: [
      { property: "a", value: 1 },
      { property: "b", value: 20 },
    ],
  });
});

test("of two calls' patches, a failed one rolls back alone", async () => {
  const host = fakeHost([LOCK]);
  const first = setItem(0, 10);
  void setItem(1, 20);
  host.calls[0]!.reject();
  await expect(first).rejects.toThrow();
  expect(host.entity("zigbee.lock").state?.value).toEqual({
    config: [
      { property: "a", value: 1 },
      { property: "b", value: 20 },
    ],
  });
});

const config = (a: number, b: number) => ({
  config: [
    { property: "a", value: a },
    { property: "b", value: b },
  ],
});

test("an answered call's item patch stays until a state has its value", async () => {
  const host = fakeHost([LOCK]);
  const done = setItem(0, 10);
  host.calls[0]!.resolve();
  await done;
  act(() => host.setValue("zigbee.lock", config(1, 3)));
  expect(host.entity("zigbee.lock").state?.value).toEqual(config(10, 3));
  act(() => host.setValue("zigbee.lock", config(10, 3)));
  act(() => host.setValue("zigbee.lock", config(4, 3)));
  expect(host.entity("zigbee.lock").state?.value).toEqual(config(4, 3));
});

test("a state with the value that comes while the call runs ends it at the answer", async () => {
  const host = fakeHost([LOCK]);
  const done = setItem(0, 10);
  act(() => host.setValue("zigbee.lock", config(10, 3)));
  host.calls[0]!.resolve();
  await done;
  act(() => host.setValue("zigbee.lock", config(4, 3)));
  expect(host.entity("zigbee.lock").state?.value).toEqual(config(4, 3));
});

test("an answered patch of the value ends with the entity's next state", async () => {
  const host = fakeHost([entity("test.lamp", "test.light", { on: false })]);
  const done = call(
    "test.lamp",
    "test.light.set",
    {},
    { optimistic: { entityId: "test.lamp", patch: { on: true } } },
  );
  host.calls[0]!.resolve();
  await done;
  expect(host.entity("test.lamp").state?.value).toEqual({ on: true });
  act(() => host.setValue("test.lamp", { on: false }));
  expect(host.entity("test.lamp").state?.value).toEqual({ on: false });
});

test("a patch of an item that is not there, or not an object, changes nothing", () => {
  const value = { config: [1], on: true };
  const item = (key: string, index: number) => ({
    entityId: "zigbee.lock",
    item: { key, index, patch: { value: 2 } },
  });
  expect(withOptimistic(value, item("config", 0))).toBe(value);
  expect(withOptimistic(value, item("config", 3))).toBe(value);
  expect(withOptimistic(value, item("on", 0))).toBe(value);
});

test("an element inside a screen reader's text is hidden from the eye", () => {
  render(
    <label>
      <span className="sr-only">
        Volume <b>max</b>
      </span>
      <input aria-label="Level" />
    </label>,
  );
  expect(isVisuallyHidden(screen.getByText("max"))).toBe(true);
  expect(isVisuallyHidden(screen.getByRole("textbox", { name: "Level" }))).toBe(
    false,
  );
});

afterEach(() => vi.restoreAllMocks());

test("a fake screen answers each media query, and tells its listeners of a change", () => {
  const wide = "(min-width: 768px)";
  const screenNow = fakeScreen((query) => query === wide);
  const md = window.matchMedia(wide);
  const dark = window.matchMedia("(prefers-color-scheme: dark)");
  expect([md.matches, md.media, dark.matches]).toEqual([true, wide, false]);
  const heard: boolean[] = [];
  const listener = () => heard.push(dark.matches);
  dark.addEventListener("change", listener);

  screenNow.change(() => true);

  expect([md.matches, dark.matches, heard]).toEqual([true, true, [true]]);
  dark.removeEventListener("change", listener);
  expect(screenNow.listeners).toBe(0);
});
