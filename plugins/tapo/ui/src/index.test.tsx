import { fireEvent, render, screen, within } from "@testing-library/react";
import type { CardSizes, Entity, EntityUi } from "@shelter/sdk";
import { hexTone, kelvinTone, LIGHT_COLOURS } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import TapoUi from "./index";
import { middleWhite, partsFor } from "./LightCard";
import type { LightState } from "./types.gen";

const ID = "tapo.strip";
const RED = "#ff0000";
const BLUE = "#0080ff";
const LIGHT: EntityUi = TapoUi.entities["tapo.light"];
// What the strip can do.
const STRIP = {
  brightness_range: { min: 0, max: 100 },
  color_temp_range: { min: 2500, max: 9000 },
  effects: ["Aurora", "Sunset"],
  features: { color: true },
};
const WHITE: LightState = {
  on: true,
  brightness: 40,
  color: null,
  color_temp: 2700,
  effect: null,
  ...STRIP,
};
let host: ReturnType<typeof fakeHost>;
const sent = () =>
  host.calls.map(({ target, op, args }) => ({ target, op, args }));

const light = (value: Partial<LightState>, extra: Partial<Entity> = {}) =>
  entity(ID, "tapo.light", { ...WHITE, ...value }, extra);

const show = (
  value: Partial<LightState>,
  extra: Partial<Entity> = {},
  size: keyof CardSizes | "detail" = "detail",
) => {
  host = fakeHost([light(value, extra)]);
  return render(
    size === "detail" ? (
      <Detail ui={TapoUi} id={ID} />
    ) : (
      <Card ui={TapoUi} id={ID} size={size} />
    ),
  );
};

const parts = () => ({
  brightness: !!screen.queryByRole("slider", { name: "Brightness" }),
  white: !!screen.queryByRole("slider", { name: "White" }),
  colour: !!screen.queryByRole("radiogroup", { name: "Color" }),
  effects: !!screen.queryByRole("radiogroup", { name: "Effect" }),
});

test("the card shows more as it grows; the detail shows everything", () => {
  const sizes = ["min", "default", "max", "detail"] as const;
  const seen = sizes.map((size) => {
    const view = show({}, {}, size);
    expect(screen.getByRole("switch", { name: "Power" })).toBeTruthy();
    const found = parts();
    view.unmount();
    return found;
  });
  expect(seen).toEqual([
    { brightness: true, white: false, colour: false, effects: false },
    { brightness: true, white: false, colour: false, effects: false },
    { brightness: true, white: true, colour: true, effects: true },
    { brightness: true, white: true, colour: true, effects: true },
  ]);
  expect(LIGHT.sizes).toEqual({ min: [2, 2], default: [4, 2], max: [4, 4] });
});

test("a card resized to three rows adds white and colour, not effects", () => {
  expect([...partsFor({ w: 4, h: 3 })]).toEqual([
    "brightness",
    "white",
    "colour",
  ]);
});

test("the card says whether the light is on, and its effect", () => {
  show({ effect: "Aurora" }, {}, "min");
  expect(screen.getByText("On")).toBeTruthy();
  expect(screen.getByText("Aurora")).toBeTruthy();
  expect(screen.getByText("40%")).toBeTruthy();
});

test("a bulb without color gets no color controls", () => {
  show({
    on: false,
    color_temp: null,
    color_temp_range: null,
    effects: [],
    features: { color: false },
  });
  expect(parts()).toEqual({
    brightness: true,
    white: false,
    colour: false,
    effects: false,
  });
  expect(screen.queryByLabelText("Color")).toBeNull();
});

test("the sliders' bounds come from the light's state, without brightness 0", () => {
  show({});
  const white = screen.getByRole("slider", { name: "White" });
  expect([
    white.getAttribute("aria-valuemin"),
    white.getAttribute("aria-valuemax"),
  ]).toEqual(["2500", "9000"]);
  const brightness = screen.getByRole("slider", { name: "Brightness" });
  expect([
    brightness.getAttribute("aria-valuemin"),
    brightness.getAttribute("aria-valuemax"),
  ]).toEqual(["1", "100"]);
});

test("another light's ranges move the bounds", () => {
  show({
    brightness: null,
    color: RED,
    color_temp: null,
    brightness_range: { min: 10, max: 80 },
    color_temp_range: { min: 2700, max: 6500 },
  });
  const white = screen.getByRole("slider", { name: "White" });
  expect([
    white.getAttribute("aria-valuemin"),
    white.getAttribute("aria-valuemax"),
  ]).toEqual(["2700", "6500"]);
  expect(
    screen
      .getByRole("slider", { name: "Brightness" })
      .getAttribute("aria-valuemin"),
  ).toBe("10");
});

test("the middle white falls on the slider's step", () => {
  expect(middleWhite({ min: 2700, max: 6500 })).toBe(4600);
  expect(middleWhite({ min: 2550, max: 6550 })).toBe(4550);
  expect(middleWhite({ min: 2550, max: 2560 })).toBe(2550);
});

test("a light without ranges draws no sliders", () => {
  show({ brightness: null, brightness_range: null, color_temp_range: null });
  expect(screen.queryByRole("slider")).toBeNull();
});

test("the swatches are the SDK's named light colours", () => {
  show({});
  const colors = screen.getByRole("radiogroup", { name: "Color" });
  expect(
    [...colors.querySelectorAll("button")].map((b) =>
      b.getAttribute("aria-label"),
    ),
  ).toEqual([
    "Red",
    "Orange",
    "Gold",
    "Green",
    "Cyan",
    "Blue",
    "Purple",
    "Pink",
  ]);
});

test("a custom colour is any colour, sent once the picker closes", () => {
  show({});
  const input = screen.getByLabelText("Custom colour");
  fireEvent.change(input, { target: { value: "#00ff00" } });
  fireEvent.change(input, { target: { value: "#0000ff" } });
  expect(sent()).toEqual([
    { target: ID, op: "tapo.light.set", args: { color: "#00ff00" } },
    { target: ID, op: "tapo.light.set", args: { color: "#0000ff" } },
  ]);
});

test("the white slider's track runs from the light's warmest white to its coolest", () => {
  const { container } = show({});
  const slider = screen
    .getByRole("slider", { name: "White" })
    .closest<HTMLElement>("[style]")!;
  const track = container.querySelector<HTMLElement>(
    '[style*="--slider-track"]',
  );
  expect(track?.contains(slider)).toBe(true);
  expect(track?.style.getPropertyValue("--slider-track")).toContain(
    "rgb(255 159 70)", // 2500 K
  );
});

test("an off light's brightness is grey, not amber: amber means on", () => {
  const fill = () =>
    screen
      .getByRole("slider", { name: "Brightness" })
      .closest("[data-fill]")!
      .getAttribute("data-fill");
  const view = show({ on: false });
  expect(fill()).toBe("idle");
  view.unmount();
  show({ on: true });
  expect(fill()).toBe("on");
});

test("many effects are chips that wrap, never a select", () => {
  show({ effects: ["A", "B", "C", "D", "E", "F", "G"] });
  expect(screen.queryByRole("combobox", { name: "Effect" })).toBeNull();
  const effects = screen.getByRole("radiogroup", { name: "Effect" });
  // With "No effect" first.
  expect(within(effects).getAllByRole("radio")).toHaveLength(8);
});

test("an entity without a state draws nothing", () => {
  const view = render(
    <>
      {LIGHT.card?.({
        entity: { ...light({}), state: null },
        size: { w: 4, h: 4 },
      })}
    </>,
  );
  expect(view.container.innerHTML).toBe("");
});

test("the switch is optimistic", () => {
  show({ on: false }, {}, "min");
  fireEvent.click(screen.getByRole("switch", { name: "Power" }));
  expect(sent()).toEqual([{ target: ID, op: "tapo.light.toggle", args: {} }]);
  expect(
    screen.getByRole("switch", { name: "Power" }).getAttribute("aria-checked"),
  ).toBe("true");
});

test("picking a color sends set and shows color mode", () => {
  show({ effect: "Aurora" });
  const blue = LIGHT_COLOURS.find((c) => c.name === "blue")!.hex;
  fireEvent.click(screen.getByRole("radio", { name: "Blue" }));
  expect(sent()[0]).toEqual({
    target: ID,
    op: "tapo.light.set",
    args: { color: blue },
  });
  expect(host.entity(ID).state?.value).toMatchObject({
    color: blue,
    color_temp: null,
    effect: null,
    on: true,
  });
});

test("an offline light is disabled", () => {
  show({}, { state: { value: { ...WHITE }, status: "offline", at: 0 } });
  expect(
    (screen.getByRole("switch", { name: "Power" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

test("a restored light can be switched, but its effects wait for a live value", () => {
  show({}, { state: { value: { ...WHITE }, status: "restored", at: 0 } });
  expect(
    (screen.getByRole("switch", { name: "Power" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
  expect(
    (screen.getByRole("radio", { name: "Aurora" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

test("a light without an effect has None selected", () => {
  show({});
  expect(
    screen.getByRole("radio", { name: "None" }).getAttribute("aria-checked"),
  ).toBe("true");
});

test("picking an effect sends it; None goes back to the last color", () => {
  show({ color: "#ff3d30", color_temp: null, effect: "Aurora" });
  fireEvent.click(screen.getByRole("radio", { name: "Sunset" }));
  fireEvent.click(screen.getByRole("radio", { name: "None" }));
  expect(sent()).toEqual([
    { target: ID, op: "tapo.light.set", args: { effect: "Sunset" } },
    { target: ID, op: "tapo.light.set", args: { color: "#ff3d30" } },
  ]);
});

test("a light's reported color still marks the swatch it came from", () => {
  // What the bulb reports for the blue it was sent.
  show({ color: "#5a8bfe", color_temp: null });
  expect(
    screen.getByRole("radio", { name: "Blue" }).getAttribute("aria-checked"),
  ).toBe("true");
});

test("the white slider has no value in color mode", () => {
  show({ color: "#ff5b4f", color_temp: null });
  expect(screen.getByText("—")).toBeTruthy();
  expect(
    screen.getByRole("radio", { name: "Red" }).getAttribute("aria-checked"),
  ).toBe("true");
});

test("a light that is on is toned with its colour at its brightness", () => {
  const tone = LIGHT.tone!;
  expect(tone(light({ color: BLUE, color_temp: null }))).toEqual(
    hexTone(BLUE, 0.4),
  );
  expect(
    tone(light({ brightness: 20, brightness_range: { min: 0, max: 50 } })),
  ).toEqual(kelvinTone(2700, 0.4));
});

test("a white light is toned with its colour temperature", () => {
  const tone = LIGHT.tone!;
  expect(tone(light({}))).toEqual(kelvinTone(2700, 0.4));
  expect(tone(light({ brightness: null, color_temp: 6500 }))).toEqual(
    kelvinTone(6500),
  );
});

test("a light that is off has no tone", () => {
  expect(LIGHT.tone!(light({ on: false }))).toBeNull();
});
