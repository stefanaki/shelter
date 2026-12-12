import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CardSizes, Entity } from "@shelter/sdk";
import { kelvinTone } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import ZigbeeUi from "./index";
import { lightPartsFor } from "./LightControls";
import type { LightState } from "./types.gen";

const ID = "zigbee.0x0017880108a1b2c3-light";
// The fixture's colour bulb: white and colour, effects and power-on behaviours.
const BULB: LightState = {
  on: true,
  brightness: 64,
  color: null,
  color_temp: 2900,
  effect: null,
  power_on_behavior: "previous",
  color_temp_range: { min: 2203, max: 6535 },
  effects: ["blink", "breathe", "stop_effect", "warp_drive"],
  power_on_behaviors: ["off", "on", "toggle", "previous"],
  features: { brightness: true, color: true },
};
// A bulb that only switches and has not said yet whether it is on.
const PLAIN: LightState = {
  on: null,
  features: { brightness: false, color: false },
};

let host: ReturnType<typeof fakeHost>;
const sent = () =>
  host.calls.map(({ target, op, args }) => ({ target, op, args }));

const show = (
  value: LightState,
  size: keyof CardSizes | "detail" = "detail",
  extra: Partial<Entity> = {},
) => {
  host = fakeHost([entity(ID, "zigbee.light", { ...value }, extra)]);
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={ID} />
    ) : (
      <Card ui={ZigbeeUi} id={ID} size={size} />
    ),
  );
};

const power = () => screen.getByRole("switch", { name: "Power" });
const parts = () => ({
  brightness: !!screen.queryByRole("slider", { name: "Brightness" }),
  white: !!screen.queryByRole("slider", { name: "White" }),
  colour: !!screen.queryByLabelText("Colour"),
  effects: !!screen.queryByRole("group", { name: "Effect" }),
  powerOn: !!screen.queryByRole("radiogroup", {
    name: "When power comes back",
  }),
});

test("a bulb with every field shows more as the card grows, and all of it in the detail", () => {
  const seen = (["min", "default", "max", "detail"] as const).map((size) => {
    const view = show(BULB, size);
    const found = parts();
    view.unmount();
    return found;
  });
  const card = { brightness: true, white: false, colour: false };
  expect(seen).toEqual([
    { ...card, effects: false, powerOn: false },
    { ...card, effects: false, powerOn: false },
    {
      brightness: true,
      white: true,
      colour: true,
      effects: true,
      powerOn: false,
    },
    {
      brightness: true,
      white: true,
      colour: true,
      effects: true,
      powerOn: true,
    },
  ]);
  expect(ZigbeeUi.entities["zigbee.light"].sizes).toEqual({
    min: [2, 2],
    default: [4, 2],
    max: [4, 4],
  });
  expect([...lightPartsFor({ w: 4, h: 3 })]).toEqual([
    "brightness",
    "white",
    "colour",
  ]);
});

test("a bulb with the fewest fields has only its switch, which still turns it on", () => {
  show(PLAIN);
  expect(parts()).toEqual({
    brightness: false,
    white: false,
    colour: false,
    effects: false,
    powerOn: false,
  });
  expect(screen.getByText("Not reported yet")).toBeTruthy();
  fireEvent.click(power());
  expect(sent()).toEqual([
    { target: ID, op: "zigbee.light.set", args: { on: true } },
  ]);
});

test("the white slider is bounded by the bulb's kelvin range", () => {
  show(BULB);
  const white = screen.getByRole("slider", { name: "White" });
  expect([
    white.getAttribute("aria-valuemin"),
    white.getAttribute("aria-valuemax"),
    white.getAttribute("aria-valuenow"),
  ]).toEqual(["2203", "6535", "2900"]);
  const brightness = screen.getByRole("slider", { name: "Brightness" });
  expect(brightness.getAttribute("aria-valuemin")).toBe("1");
});

test("the switch is optimistic, shows that it sends, and rolls back when the call fails", async () => {
  show(BULB, "min");
  fireEvent.click(power());
  expect(sent()).toEqual([
    { target: ID, op: "zigbee.light.set", args: { on: false } },
  ]);
  expect(power().getAttribute("aria-checked")).toBe("false");
  expect(screen.getByRole("status", { name: "Sending" })).toBeTruthy();

  host.calls[0]!.reject("Zigbee2MQTT did not answer");
  await waitFor(() =>
    expect(power().getAttribute("aria-checked")).toBe("true"),
  );
  expect(screen.queryByRole("status", { name: "Sending" })).toBeNull();
  expect(host.notices).toEqual(["Error: Zigbee2MQTT did not answer"]);
});

test("a colour turns the light on and leaves white mode", () => {
  show({ ...BULB, on: false });
  // The SDK's named light colours, and any other through the custom one.
  expect(screen.getByRole("radio", { name: "Red" })).toBeTruthy();
  const colour = screen.getByLabelText("Custom colour") as HTMLInputElement;
  colour.value = "#ff3d30";
  colour.dispatchEvent(new Event("change", { bubbles: true }));
  expect(sent()).toEqual([
    { target: ID, op: "zigbee.light.set", args: { color: "#ff3d30" } },
  ]);
  expect(host.entity(ID).state?.value).toMatchObject({
    on: true,
    color: "#ff3d30",
    color_temp: null,
  });
});

test("effects and power-on behaviours are named, and send the device's own word", () => {
  show(BULB);
  fireEvent.click(screen.getByRole("button", { name: "Stop effect" }));
  fireEvent.click(screen.getByRole("button", { name: "Warp drive" }));
  fireEvent.click(screen.getByRole("radio", { name: "Stays off" }));
  expect(sent().map(({ args }) => args)).toEqual([
    { effect: "stop_effect" },
    { effect: "warp_drive" },
    { power_on_behavior: "off" },
  ]);
  expect(
    screen
      .getByRole("radio", { name: "Stays off" })
      .getAttribute("aria-checked"),
  ).toBe("true");
});

test("an offline bulb keeps its state and its controls wait", () => {
  show(BULB, "detail", {
    state: { value: { ...BULB }, status: "offline", at: 0 },
  });
  expect((power() as HTMLButtonElement).disabled).toBe(true);
  expect(
    (screen.getByRole("button", { name: "Blink" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(
    (screen.getByLabelText("Custom colour") as HTMLInputElement).disabled,
  ).toBe(true);
});

test("a light that is on is toned with its colour or its white, at its brightness", () => {
  const tone = ZigbeeUi.entities["zigbee.light"].tone!;
  const light = (value: Partial<LightState>) =>
    entity(ID, "zigbee.light", { ...BULB, ...value });
  expect(tone(light({}))).toEqual(kelvinTone(2900, 0.64));
  expect(tone(light({ color: "#0080ff", color_temp: null }))).toEqual({
    rgb: [0, 128, 255],
    level: 0.64,
  });
  expect(tone(light({ on: false }))).toBeNull();
  expect(tone(light({ on: null }))).toBeNull();
});

test("brightness and white turn the light on; white leaves colour mode", () => {
  show({ ...BULB, on: false, color: "#ff3d30", color_temp: null });
  fireEvent.keyDown(screen.getByRole("slider", { name: "Brightness" }), {
    key: "ArrowLeft",
  });
  expect(sent()).toEqual([
    { target: ID, op: "zigbee.light.set", args: { brightness: 63 } },
  ]);
  expect(host.entity(ID).state?.value).toMatchObject({
    on: true,
    brightness: 63,
  });

  fireEvent.keyDown(screen.getByRole("slider", { name: "White" }), {
    key: "End",
  });
  expect(sent()[1]).toEqual({
    target: ID,
    op: "zigbee.light.set",
    args: { color_temp: 6535 },
  });
  expect(host.entity(ID).state?.value).toMatchObject({
    on: true,
    color_temp: 6535,
    color: null,
    effect: null,
  });
});

test("the line under On names the light's effect as the buttons do", () => {
  show({ ...BULB, effect: "stop_effect" }, "min");
  expect(screen.getByText("Stop effect")).toBeTruthy();
});
