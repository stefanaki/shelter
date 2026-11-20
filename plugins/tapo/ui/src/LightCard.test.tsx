import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { entity, fakeHost } from "@shelter/sdk/testing";
import TapoUi from "./index";
import { nearestSwatch } from "./LightCard";

const CAPS = ["brightness", "color", "color_temp", "effects"];
let host: ReturnType<typeof fakeHost>;
const sent = () => host.calls.map(({ action, args }) => ({ action, args }));

const show = (value: Record<string, unknown>, extra = {}) => {
  const strip = entity("tapo.strip", "tapo.light", value, {
    capabilities: CAPS,
    options: { effects: ["Aurora", "Sunset"] },
    ...extra,
  });
  host = fakeHost([strip]);
  const Card = () => <TapoUi slot="card" surface="mobile" entity={host.entity("tapo.strip")} />;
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
  show({ on: false, brightness: 40 }, { capabilities: ["brightness"], options: {} });
  expect(screen.queryByRole("group", { name: "Color" })).toBeNull();
  expect(screen.queryByRole("group", { name: "Effect" })).toBeNull();
});

test("toggle is optimistic", () => {
  show({ on: false, brightness: 40 });
  fireEvent.click(screen.getByRole("button", { name: "Off" }));
  expect(sent()).toEqual([{ action: "tapo.toggle", args: { light: "tapo.strip" } }]);
  expect(screen.getByRole("button", { name: "On" }).getAttribute("aria-pressed")).toBe("true");
});

test("picking a color sends set_light and shows color mode", () => {
  show({ on: true, brightness: 40, color: null, color_temp: 2700, effect: "Aurora" });
  fireEvent.click(screen.getByRole("button", { name: "Blue" }));
  expect(sent()[0]).toEqual({ action: "tapo.set_light", args: { light: "tapo.strip", color: "#007aff" } });
  const v = host.entity("tapo.strip").state?.value;
  expect(v).toMatchObject({ color: "#007aff", color_temp: null, effect: null, on: true });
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

test("a light's reported color still marks the swatch it came from", () => {
  expect(nearestSwatch("#0077ff")).toBe("#007aff"); // what the bulb reports for Blue
  expect(nearestSwatch("#ffffff")).toBeNull();
});

test("the white slider has no value in color mode", () => {
  show({ on: true, brightness: 40, color: "#ff3d30", color_temp: null, effect: null });
  expect(screen.getByText("—")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Red" }).getAttribute("aria-pressed")).toBe("true");
});
