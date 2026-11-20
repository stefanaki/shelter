import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { entity, fakeHost } from "@shelter/sdk/testing";
import TapoUi from "./index";
import { kelvinTint, middleWhite, nearestColor } from "./LightCard";

const CAPS = ["brightness", "color", "color_temp", "effects"];
const RED = "#ff0000";
const BLUE = "#0080ff";
const RANGES = { brightness: { min: 0, max: 100 }, color_temp: { min: 2500, max: 9000 } };
let host: ReturnType<typeof fakeHost>;
const sent = () => host.calls.map(({ action, args }) => ({ action, args }));

const show = (value: Record<string, unknown>, extra = {}) => {
  const strip = entity("tapo.strip", "tapo.light", value, {
    capabilities: CAPS,
    options: { effects: ["Aurora", "Sunset"], colors: [RED, BLUE] },
    ranges: RANGES,
    ...extra,
  });
  host = fakeHost([strip]);
  const Card = () => <>{TapoUi.card!({ entity: host.entity("tapo.strip"), size: { w: 4, h: 4 }, surface: "mobile" })}</>;
  const view = render(<Card />);
  host.store.subscribe(() => view.rerender(<Card />));
  return view;
};

test("shows controls for the light's capabilities", () => {
  show({ on: true, brightness: 40, color: null, color_temp: 2700, effect: null });
  expect(screen.getByRole("slider", { name: "Brightness" })).toBeTruthy();
  expect(screen.getByRole("slider", { name: "White" })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Color" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Aurora" })).toBeTruthy();
});

test("a bulb without color gets no color controls", () => {
  show({ on: false, brightness: 40 }, { capabilities: ["brightness"], options: {}, ranges: { brightness: RANGES.brightness } });
  expect(screen.queryByRole("group", { name: "Color" })).toBeNull();
  expect(screen.queryByLabelText("Color")).toBeNull();
  expect(screen.queryByRole("group", { name: "Effect" })).toBeNull();
  expect(screen.queryByRole("slider", { name: "White" })).toBeNull();
});

test("the sliders' bounds come from the light's ranges", () => {
  show({ on: true, brightness: 40, color: null, color_temp: 2700, effect: null });
  const white = screen.getByRole("slider", { name: "White" });
  expect([white.getAttribute("min"), white.getAttribute("max")]).toEqual(["2500", "9000"]);
  const brightness = screen.getByRole("slider", { name: "Brightness" });
  expect([brightness.getAttribute("min"), brightness.getAttribute("max")]).toEqual(["1", "100"]);
});

test("another light's range moves the bounds and the default white", () => {
  const ranges = { brightness: { min: 10, max: 80 }, color_temp: { min: 2700, max: 6500 } };
  show({ on: true, brightness: null, color: "#ff0000", color_temp: null, effect: null }, { ranges });
  const white = screen.getByRole("slider", { name: "White" });
  expect([white.getAttribute("min"), white.getAttribute("max")]).toEqual(["2700", "6500"]);
  expect(white.getAttribute("value")).toBe(String(middleWhite(ranges.color_temp)));
  expect(screen.getByRole("slider", { name: "Brightness" }).getAttribute("min")).toBe("10");
  expect(middleWhite(ranges.color_temp)).toBe(4600);
  expect(middleWhite({ min: 2550, max: 6550 })).toBe(4550);
  expect(middleWhite({ min: 2550, max: 2560 })).toBe(2550);
});

test("a light without ranges draws no sliders", () => {
  show({ on: true, brightness: 40, color: null, color_temp: 2700, effect: null }, { ranges: {} });
  expect(screen.queryByRole("slider")).toBeNull();
});

test("the swatches are the light's colour presets", () => {
  show({ on: true, brightness: 40, color: null, color_temp: 2700, effect: null });
  const colors = screen.getByRole("group", { name: "Color" });
  expect([...colors.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual([RED, BLUE]);
});

test("a light without presets gets a colour input", () => {
  show({ on: true, brightness: 40, color: null, color_temp: 2700, effect: null }, { options: {} });
  expect(screen.queryByRole("group", { name: "Color" })).toBeNull();
  const input = screen.getByLabelText("Color") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "#00ff00" } });
  fireEvent.change(screen.getByLabelText("Color"), { target: { value: "#0000ff" } });
  expect(sent()).toEqual([
    { action: "tapo.set_light", args: { light: "tapo.strip", color: "#00ff00" } },
    { action: "tapo.set_light", args: { light: "tapo.strip", color: "#0000ff" } },
  ]);
});

test("the glow follows the light's own range", () => {
  expect(kelvinTint(2500, RANGES.color_temp)).toBe("rgb(255, 190, 120)");
  expect(kelvinTint(9000, RANGES.color_temp)).toBe("rgb(220, 232, 255)");
  expect(kelvinTint(6500, { min: 2700, max: 6500 })).toBe("rgb(220, 232, 255)");
});

test("the card draws only Tapo lights", () => {
  const plug = entity("tapo.plug", "tapo.plug", { on: true });
  const view = render(<>{TapoUi.card!({ entity: plug, size: { w: 4, h: 4 }, surface: "mobile" })}</>);
  expect(view.container.innerHTML).toBe("");
});

test("toggle is optimistic", () => {
  show({ on: false, brightness: 40 });
  fireEvent.click(screen.getByRole("button", { name: "Off" }));
  expect(sent()).toEqual([{ action: "tapo.toggle", args: { light: "tapo.strip" } }]);
  expect(screen.getByRole("button", { name: "On" }).getAttribute("aria-pressed")).toBe("true");
});

test("picking a color sends set_light and shows color mode", () => {
  show({ on: true, brightness: 40, color: null, color_temp: 2700, effect: "Aurora" });
  fireEvent.click(screen.getByRole("button", { name: BLUE }));
  expect(sent()[0]).toEqual({ action: "tapo.set_light", args: { light: "tapo.strip", color: BLUE } });
  const v = host.entity("tapo.strip").state?.value;
  expect(v).toMatchObject({ color: BLUE, color_temp: null, effect: null, on: true });
});

test("an offline light is disabled and says so", () => {
  show({ on: true, brightness: 40 }, { state: { value: { on: true, brightness: 40 }, status: "offline", at: 0 } });
  expect(screen.getByText("Unavailable")).toBeTruthy();
  expect((screen.getByRole("button", { name: "On" }) as HTMLButtonElement).disabled).toBe(true);
});

test("a restored light can be switched, but its effects wait for a live value", () => {
  show({ on: true, brightness: 40, effect: null }, {
    state: { value: { on: true, brightness: 40, effect: null }, status: "restored", at: 0 },
  });
  expect(screen.getByText("Last known")).toBeTruthy();
  expect((screen.getByRole("button", { name: "On" }) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole("button", { name: "Aurora" }) as HTMLButtonElement).disabled).toBe(true);
});

test("picking an effect sends it; None goes back to the last color", () => {
  show({ on: true, brightness: 40, color: "#ff3d30", color_temp: null, effect: "Aurora" });
  fireEvent.click(screen.getByRole("button", { name: "Sunset" }));
  fireEvent.click(screen.getByRole("button", { name: "None" }));
  expect(sent()).toEqual([
    { action: "tapo.set_light", args: { light: "tapo.strip", effect: "Sunset" } },
    { action: "tapo.set_light", args: { light: "tapo.strip", color: "#ff3d30" } },
  ]);
});

test("a light's reported color still marks the preset it came from", () => {
  expect(nearestColor("#0077ff", [RED, BLUE])).toBe(BLUE); // what the bulb reports for it
  expect(nearestColor("#ffffff", [RED, BLUE])).toBeNull();
});

test("the white slider has no value in color mode", () => {
  show({ on: true, brightness: 40, color: "#ff0500", color_temp: null, effect: null });
  expect(screen.getByText("—")).toBeTruthy();
  expect(screen.getByRole("button", { name: RED }).getAttribute("aria-pressed")).toBe("true");
});
