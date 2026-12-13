import { act, fireEvent, render, screen } from "@testing-library/react";
import type { CardSizes } from "@shelter/sdk";
import {
  Card,
  entity,
  recordingHost,
  REPEAT_DELAY_MS,
  REPEAT_EVERY_MS,
} from "@shelter/sdk/testing";
import { afterEach, expect, test, vi } from "vitest";
import LgtvUi from "./index";
import type { LgTvState } from "./types.gen";

const tvValue: LgTvState = {
  on: true,
  app: "netflix",
  app_name: "Netflix",
  volume: 20,
  muted: false,
  inputs: [{ id: "HDMI_1", name: "HDMI 1", connected: true }],
  input: null,
  features: { wake: true },
};

// As the plugin sends a TV that is off: nothing on screen, the last levels kept.
const OFF: Partial<LgTvState> = {
  on: false,
  app: null,
  app_name: null,
  input: null,
};

let sent: { target: string; op: string; args: object }[] = [];

const show = (value: Partial<LgTvState>, size: keyof CardSizes = "default") => {
  const host = recordingHost([
    entity("lgtv.tv", ["lgtv.tv", "media.tv"], { ...tvValue, ...value }),
  ]);
  sent = host.sent;
  return render(<Card ui={LgtvUi} id="lgtv.tv" size={size} />);
};

const button = (name: string) => screen.getByRole("button", { name });
const commands = () =>
  sent.map((c) =>
    c.op === "media.tv.remote"
      ? (c.args as { command?: string }).command
      : c.op,
  );

afterEach(() => vi.useRealTimers());

test("every size shows power, what is on and the volume keys; the tallest adds the arrows", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show({}, size);
    const found = [
      !!screen.queryByRole("switch", { name: "Power" }),
      !!screen.queryByText("Netflix"),
      !!screen.queryByRole("button", { name: "Volume up" }),
      !!screen.queryByRole("button", { name: "Mute" }),
      !!screen.queryByRole("group", { name: "Arrows" }),
    ];
    view.unmount();
    return found;
  });
  expect(seen).toEqual([
    [true, true, true, true, false],
    [true, true, true, true, false],
    [true, true, true, true, true],
  ]);
  expect(LgtvUi.entities["lgtv.tv"].sizes).toEqual({
    min: [2, 2],
    default: [4, 2],
    max: [4, 4],
  });
});

test("the input on screen is shown in place of the app, with the volume", () => {
  show({ input: "HDMI_1", app_name: "HDMI" });
  expect(screen.getByText("HDMI 1")).toBeTruthy();
  expect(screen.getByText("Volume 20")).toBeTruthy();
});

test("the switch turns the TV on, and an off TV shows no volume", () => {
  show(OFF);
  expect(screen.getByText("Off")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Volume up" })).toBeNull();
  fireEvent.click(screen.getByRole("switch", { name: "Power" }));
  expect(sent).toEqual([
    { target: "lgtv.tv", op: "media.tv.power", args: { on: true } },
  ]);
});

test("volume and mute call the TV, and the card follows at once", () => {
  show({});
  fireEvent.click(button("Volume down"));
  fireEvent.click(button("Mute"));
  expect(commands()).toEqual(["volume_down", "mute"]);
  expect(screen.getByText("Muted")).toBeTruthy();
  expect(button("Mute").getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(button("Mute"));
  expect(commands().at(-1)).toBe("unmute");
});

test("a held volume key keeps stepping, from the level it has reached", async () => {
  vi.useFakeTimers();
  show({});
  const up = button("Volume up");
  fireEvent.pointerDown(up, { button: 0, pointerId: 1 });
  // Step by step, so the card draws each level as the TV would show it.
  for (const ms of [REPEAT_DELAY_MS, REPEAT_EVERY_MS, REPEAT_EVERY_MS])
    await act(async () => vi.advanceTimersByTime(ms));
  fireEvent.pointerUp(up, { pointerId: 1 });
  fireEvent.click(up);
  expect(commands()).toEqual(["volume_up", "volume_up", "volume_up"]);
  expect(screen.getByText("Volume 23")).toBeTruthy();
});

test("the arrows on the tallest card press the TV's keys", () => {
  show({}, "max");
  for (const name of ["Up", "Left", "OK", "Right", "Down"])
    fireEvent.click(button(name));
  expect(commands()).toEqual(["up", "left", "ok", "right", "down"]);
});

test("a TV without volume or mute shows no keys for them", () => {
  const view = show({ volume: null, muted: null });
  expect(screen.getByRole("switch", { name: "Power" })).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  view.unmount();
  show({ volume: null, muted: null }, "max");
  expect(screen.getByRole("switch", { name: "Power" })).toBeTruthy();
  expect(
    screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")),
  ).toEqual(["Up", "Left", "OK", "Right", "Down"]);
});

test("a TV that is on glows; off, it does not", () => {
  const tone = LgtvUi.entities["lgtv.tv"].tone!;
  expect(tone(entity("lgtv.tv", "lgtv.tv", { ...tvValue }))?.rgb).toHaveLength(
    3,
  );
  expect(tone(entity("lgtv.tv", "lgtv.tv", { ...tvValue, ...OFF }))).toBeNull();
  expect(tone(entity("lgtv.tv", "lgtv.tv", {}))).toBeNull();
});
