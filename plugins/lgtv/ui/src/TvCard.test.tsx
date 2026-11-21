import { act, fireEvent, render, screen } from "@testing-library/react";
import { REPEAT_DELAY_MS, REPEAT_EVERY_MS, type CardSizes } from "@shelter/sdk";
import { Card, entity, recordingHost } from "@shelter/sdk/testing";
import { afterEach, expect, test, vi } from "vitest";
import LgtvUi from "./index";

const ALL = ["power", "volume", "mute", "media", "remote", "input", "channels", "app_launch"];

const tvValue = {
  on: true,
  app: "netflix",
  app_name: "Netflix",
  volume: 20,
  muted: false,
  inputs: [{ id: "HDMI_1", name: "HDMI 1", connected: true }],
  input: null,
};

let sent: { action: string; args: Record<string, unknown> }[] = [];

const show = (value: Record<string, unknown>, size: keyof CardSizes = "default", capabilities = ALL) => {
  const host = recordingHost([entity("lgtv.tv", "tv", value, { capabilities })]);
  sent = host.sent;
  return render(<Card ui={LgtvUi} id="lgtv.tv" size={size} />);
};

const button = (name: string) => screen.getByRole("button", { name });
const commands = () => sent.map((c) => (c.action === "tv.remote" ? c.args.command : c.action));

afterEach(() => vi.useRealTimers());

test("every size shows power, what is on and the volume keys; the tallest adds the arrows", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show(tvValue, size);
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
});

test("the input on screen is shown in place of the app, with the volume", () => {
  show({ ...tvValue, input: "HDMI_1", app_name: "HDMI" });
  expect(screen.getByText("HDMI 1")).toBeTruthy();
  expect(screen.getByText("Volume 20")).toBeTruthy();
});

test("the switch turns the TV on, and an off TV shows no volume", () => {
  show({ ...tvValue, on: false });
  expect(screen.getByText("Off")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Volume up" })).toBeNull();
  fireEvent.click(screen.getByRole("switch", { name: "Power" }));
  expect(sent).toEqual([{ action: "tv.power", args: { tv: "lgtv.tv", on: true } }]);
});

test("volume and mute call the TV, and the card follows at once", () => {
  show(tvValue);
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
  show(tvValue);
  const up = button("Volume up");
  fireEvent.pointerDown(up, { button: 0, pointerId: 1 });
  // Step by step, so the card draws each level as the TV would show it.
  for (const ms of [REPEAT_DELAY_MS, REPEAT_EVERY_MS, REPEAT_EVERY_MS]) await act(async () => vi.advanceTimersByTime(ms));
  fireEvent.pointerUp(up, { pointerId: 1 });
  fireEvent.click(up);
  expect(commands()).toEqual(["volume_up", "volume_up", "volume_up"]);
  expect(screen.getByText("Volume 23")).toBeTruthy();
});

test("the arrows on the tallest card press the TV's keys", () => {
  show(tvValue, "max");
  for (const name of ["Up", "Left", "OK", "Right", "Down"]) fireEvent.click(button(name));
  expect(commands()).toEqual(["up", "left", "ok", "right", "down"]);
});

test("controls follow capabilities", () => {
  show(tvValue, "max", ["power"]);
  expect(screen.getByRole("switch", { name: "Power" })).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
