import { fireEvent, render, screen } from "@testing-library/react";
import type { CardSizes, EntityOut } from "@shelter/sdk";
import { hexTone, kelvinTone } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import TapoUi from "./index";
import { middleWhite, nearestColor, partsFor } from "./Light";

const ID = "tapo.strip";
const CAPS = ["brightness", "color", "color_temp", "effects"];
const RED = "#ff0000";
const BLUE = "#0080ff";
const RANGES = { brightness: { min: 0, max: 100 }, color_temp: { min: 2500, max: 9000 } };
const WHITE = { on: true, brightness: 40, color: null, color_temp: 2700, effect: null };
let host: ReturnType<typeof fakeHost>;
const sent = () => host.calls.map(({ action, args }) => ({ action, args }));

const light = (value: Record<string, unknown>, extra: Partial<EntityOut> = {}) =>
  entity(ID, "tapo.light", value, {
    capabilities: CAPS,
    options: { effects: ["Aurora", "Sunset"], colors: [RED, BLUE] },
    ranges: RANGES,
    ...extra,
  });

/** The light's card at one of its sizes, or its detail. */
const show = (value: Record<string, unknown>, extra: Partial<EntityOut> = {}, size: keyof CardSizes | "detail" = "detail") => {
  host = fakeHost([light(value, extra)]);
  return render(size === "detail" ? <Detail ui={TapoUi} id={ID} /> : <Card ui={TapoUi} id={ID} size={size} />);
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
    const view = show(WHITE, {}, size);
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
  expect(TapoUi.sizes["tapo.light"]).toEqual({ min: [2, 2], default: [4, 2], max: [4, 4] });
});

test("a card resized to three rows adds white and colour, not effects", () => {
  expect([...partsFor({ w: 4, h: 3 })]).toEqual(["brightness", "white", "colour"]);
});

test("the card says whether the light is on, and its effect", () => {
  show({ ...WHITE, effect: "Aurora" }, {}, "min");
  expect(screen.getByText("On")).toBeTruthy();
  expect(screen.getByText("Aurora")).toBeTruthy();
  expect(screen.getByText("40%")).toBeTruthy();
});

test("a bulb without color gets no color controls", () => {
  show({ on: false, brightness: 40 }, { capabilities: ["brightness"], options: {}, ranges: { brightness: RANGES.brightness } });
  expect(parts()).toEqual({ brightness: true, white: false, colour: false, effects: false });
  expect(screen.queryByLabelText("Color")).toBeNull();
});

test("the sliders' bounds come from the light's ranges, without brightness 0", () => {
  show(WHITE);
  const white = screen.getByRole("slider", { name: "White" });
  expect([white.getAttribute("aria-valuemin"), white.getAttribute("aria-valuemax")]).toEqual(["2500", "9000"]);
  const brightness = screen.getByRole("slider", { name: "Brightness" });
  expect([brightness.getAttribute("aria-valuemin"), brightness.getAttribute("aria-valuemax")]).toEqual(["1", "100"]);
});

test("another light's range moves the bounds", () => {
  const ranges = { brightness: { min: 10, max: 80 }, color_temp: { min: 2700, max: 6500 } };
  show({ on: true, brightness: null, color: RED, color_temp: null, effect: null }, { ranges });
  const white = screen.getByRole("slider", { name: "White" });
  expect([white.getAttribute("aria-valuemin"), white.getAttribute("aria-valuemax")]).toEqual(["2700", "6500"]);
  expect(screen.getByRole("slider", { name: "Brightness" }).getAttribute("aria-valuemin")).toBe("10");
});

test("the middle white falls on the slider's step", () => {
  expect(middleWhite({ min: 2700, max: 6500 })).toBe(4600);
  expect(middleWhite({ min: 2550, max: 6550 })).toBe(4550);
  expect(middleWhite({ min: 2550, max: 2560 })).toBe(2550);
});

test("a light without ranges draws no sliders", () => {
  show(WHITE, { ranges: {} });
  expect(screen.queryByRole("slider")).toBeNull();
});

test("the swatches are the light's colour presets", () => {
  show(WHITE);
  const colors = screen.getByRole("radiogroup", { name: "Color" });
  expect([...colors.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual([RED, BLUE]);
});

test("a light without presets gets a colour input", () => {
  show(WHITE, { options: {} });
  expect(screen.queryByRole("radiogroup", { name: "Color" })).toBeNull();
  const input = screen.getByLabelText("Color");
  fireEvent.change(input, { target: { value: "#00ff00" } });
  fireEvent.change(input, { target: { value: "#0000ff" } });
  expect(sent()).toEqual([
    { action: "tapo.set_light", args: { light: ID, color: "#00ff00" } },
    { action: "tapo.set_light", args: { light: ID, color: "#0000ff" } },
  ]);
});

test("the card draws only Tapo lights", () => {
  const plug = entity("tapo.plug", "tapo.plug", { on: true });
  const view = render(<>{TapoUi.card({ entity: plug, size: { w: 4, h: 4 }, surface: "mobile" })}</>);
  expect(view.container.innerHTML).toBe("");
  expect(TapoUi.detail({ entity: plug, surface: "mobile" })).toBeNull();
});

test("the switch is optimistic", () => {
  show({ on: false, brightness: 40 }, {}, "min");
  fireEvent.click(screen.getByRole("switch", { name: "Power" }));
  expect(sent()).toEqual([{ action: "tapo.toggle", args: { light: ID } }]);
  expect(screen.getByRole("switch", { name: "Power" }).getAttribute("aria-checked")).toBe("true");
});

test("picking a color sends set_light and shows color mode", () => {
  show({ ...WHITE, effect: "Aurora" });
  fireEvent.click(screen.getByRole("radio", { name: BLUE }));
  expect(sent()[0]).toEqual({ action: "tapo.set_light", args: { light: ID, color: BLUE } });
  expect(host.entity(ID).state?.value).toMatchObject({ color: BLUE, color_temp: null, effect: null, on: true });
});

test("an offline light is disabled", () => {
  show({ on: true, brightness: 40 }, { state: { value: { on: true, brightness: 40 }, status: "offline", at: 0 } });
  expect((screen.getByRole("switch", { name: "Power" }) as HTMLButtonElement).disabled).toBe(true);
});

test("a restored light can be switched, but its effects wait for a live value", () => {
  show({ on: true, brightness: 40, effect: null }, { state: { value: { on: true, brightness: 40, effect: null }, status: "restored", at: 0 } });
  expect((screen.getByRole("switch", { name: "Power" }) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole("radio", { name: "Aurora" }) as HTMLButtonElement).disabled).toBe(true);
});

test("a light without an effect has None selected", () => {
  show(WHITE);
  expect(screen.getByRole("radio", { name: "None" }).getAttribute("aria-checked")).toBe("true");
});

test("picking an effect sends it; None goes back to the last color", () => {
  show({ on: true, brightness: 40, color: "#ff3d30", color_temp: null, effect: "Aurora" });
  fireEvent.click(screen.getByRole("radio", { name: "Sunset" }));
  fireEvent.click(screen.getByRole("radio", { name: "None" }));
  expect(sent()).toEqual([
    { action: "tapo.set_light", args: { light: ID, effect: "Sunset" } },
    { action: "tapo.set_light", args: { light: ID, color: "#ff3d30" } },
  ]);
});

test("a light's reported color still marks the preset it came from", () => {
  expect(nearestColor("#0077ff", [RED, BLUE])).toBe(BLUE); // what the bulb reports for it
  expect(nearestColor("#ffffff", [RED, BLUE])).toBeNull();
});

test("the white slider has no value in color mode", () => {
  show({ on: true, brightness: 40, color: "#ff0500", color_temp: null, effect: null });
  expect(screen.getByText("—")).toBeTruthy();
  expect(screen.getByRole("radio", { name: RED }).getAttribute("aria-checked")).toBe("true");
});

test("a light that is on is toned with its colour at its brightness", () => {
  expect(TapoUi.tone(light({ ...WHITE, color: BLUE, color_temp: null }))).toEqual(hexTone(BLUE, 0.4));
  const halfScale = { ...RANGES, brightness: { min: 0, max: 50 } };
  expect(TapoUi.tone(light({ ...WHITE, brightness: 20 }, { ranges: halfScale }))).toEqual(kelvinTone(2700, 0.4));
});

test("a white light is toned with its colour temperature", () => {
  expect(TapoUi.tone(light(WHITE))).toEqual(kelvinTone(2700, 0.4));
  expect(TapoUi.tone(light({ on: true, brightness: null, color: null, color_temp: 6500 }))).toEqual(kelvinTone(6500));
});

test("a light that is off has no tone", () => {
  expect(TapoUi.tone(light({ ...WHITE, on: false }))).toBeNull();
  expect(TapoUi.tone(entity("tapo.other", "tapo.thing", { on: true }))).toBeNull();
});
