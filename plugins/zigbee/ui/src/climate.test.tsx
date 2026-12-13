import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { FlameIcon, ThermometerSimpleIcon } from "@phosphor-icons/react";
import type { CardSizes, Entity } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ZigbeeUi from "./index";
import { SEND_AFTER_MS } from "./Setpoint";
import type { ClimateState, DeviceState, DeviceValue } from "./types.gen";

const IEEE = "0x00158d0002b5c7e1";
const CLIMATE = `zigbee.${IEEE}-climate`;
const NOW_S = Date.now() / 1000;

// A thermostat with every field: heating and cooling, its modes, presets and fan modes.
const HALL: ClimateState = {
  local_temperature: 20.4,
  heating_setpoint: 21,
  cooling_setpoint: 25,
  system_mode: "heat",
  running_state: "heat",
  preset: "comfort",
  fan_mode: "auto",
  valve_position: 62,
  window_open: true,
  heating_range: { min: 5, max: 30, step: 0.5 },
  cooling_range: { min: 16, max: 32, step: 0.5 },
  system_modes: ["off", "heat", "cool", "auto"],
  presets: ["comfort", "eco", "boost"],
  fan_modes: ["auto", "low", "high"],
  measured: ["local_temperature"],
};
// A climate with the fewest fields: it has said nothing and takes no setpoint.
const BARE: ClimateState = {
  system_modes: [],
  presets: [],
  fan_modes: [],
  measured: [],
};
// A radiator valve that heats only, idle, with one mode and no step of its own.
const RADIATOR: ClimateState = {
  local_temperature: 19.5,
  heating_setpoint: 29.5,
  system_mode: "heat",
  running_state: "idle",
  heating_range: { min: 5, max: 30 },
  system_modes: ["heat"],
  measured: ["local_temperature"],
};

function lockValue(property: string, value: unknown): DeviceValue {
  const expose =
    property === "child_lock"
      ? {
          type: "binary",
          property,
          value_on: "LOCK",
          value_off: "UNLOCK",
        }
      : { type: "enum", property, values: ["unlock", "lock1", "lock2"] };
  return { expose, value };
}

const DEVICE: DeviceState = {
  battery: 78,
  link_quality: 120,
  last_seen: NOW_S - 120,
  writable: ["child_lock"],
  info: {
    ieee_address: IEEE,
    device_type: "EndDevice",
    interview_state: "SUCCESSFUL",
    supported: true,
    supports_ota: false,
  },
  config: [],
  values: [lockValue("child_lock", "LOCK")],
  options: [],
  restart_required: false,
  endpoints: [],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(NOW_S * 1000);
});
afterEach(() => vi.useRealTimers());

interface Sent {
  op: string;
  args: object;
  resolve(): void;
  reject(message?: string): void;
}

let host: ReturnType<typeof fakeHost>;
let calls: Sent[];
let queried: [string, unknown][];
const sent = () => calls.map(({ op, args }) => ({ op, args }));
const SERIES = { kind: "series", unit: "°C", times: [], series: [] };

const show = (
  value: ClimateState,
  size: keyof CardSizes | "detail" = "detail",
  more: { device?: DeviceState | null; extra?: Partial<Entity> } = {},
) => {
  const device = more.device === undefined ? DEVICE : more.device;
  calls = [];
  queried = [];
  host = fakeHost(
    [
      entity(
        CLIMATE,
        "zigbee.climate",
        { ...value },
        { name: "Hall", ...more.extra },
      ),
      ...(device === null
        ? []
        : [entity(`zigbee.${IEEE}`, "zigbee.device", { ...device })]),
    ],
    {
      answer: (_target, op, args) => {
        if (op.endsWith(".history")) {
          queried.push([op, args]);
          return SERIES;
        }
        return new Promise((resolve, reject) =>
          calls.push({
            op,
            args,
            resolve: () => resolve(null),
            reject: (message = "failed") => reject(new Error(message)),
          }),
        );
      },
    },
  );
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={CLIMATE} />
    ) : (
      <Card ui={ZigbeeUi} id={CLIMATE} size={size} />
    ),
  );
};
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const target = (name = "Heat to") => screen.getByRole("spinbutton", { name });
const shown = (name = "Heat to") => target(name).getAttribute("aria-valuetext");
const climateUi = ZigbeeUi.entities["zigbee.climate"];

test("a thermostat shows the room, what it does and its target, and more as the card grows", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show(HALL, size);
    const found = {
      room: !!screen.queryByText("20.4 °C"),
      heating: !!screen.queryByText("Heating"),
      target: shown(),
      named: screen.queryAllByText("Heat to").length > 0,
      mode: !!screen.queryByRole("radiogroup", { name: "Mode" }),
      preset: !!screen.queryByRole("radiogroup", { name: "Preset" }),
      slider: !!screen.queryByRole("slider"),
      marks: !!screen.queryByRole("list", { name: "Status" }),
      facts: !!screen.queryByRole("list", { name: "Device" }),
    };
    view.unmount();
    return found;
  });
  const small = {
    room: true,
    heating: true,
    target: "21.0 °C",
    named: true,
    mode: false,
    preset: false,
    slider: false,
    marks: false,
    facts: false,
  };
  expect(seen).toEqual([
    small,
    small,
    {
      ...small,
      mode: true,
      preset: true,
      slider: true,
      marks: true,
      facts: true,
    },
  ]);
  expect(climateUi.sizes).toEqual({
    min: [2, 2],
    default: [4, 2],
    max: [4, 4],
  });
});

test("heating takes the theme's heat colour, on its word, its glyph and its target", () => {
  show(HALL, "default");
  expect(screen.getByText("Heating").className).toMatch(/text-heat/);
  expect(target().className).toMatch(/text-heat/);
  expect(climateUi.icon(host.entity(CLIMATE))).toBe(FlameIcon);
});

test("each setpoint's slider fills in the colour of what it keeps", () => {
  show(HALL);
  const fill = (name: string) =>
    screen.getByText(name, { selector: "span" }).closest("[class*='--on']")
      ?.className;
  expect(fill("Heat to")).toMatch(/--on:var\(--heat\)/);
  expect(fill("Cool to")).toMatch(/--on:var\(--cool\)/);
});

test("an idle radiator reads quiet, and leads with its one setpoint as the target", () => {
  show(RADIATOR, "max");
  expect(screen.getByText("Idle").className).not.toMatch(/text-heat/);
  expect(target("Target temperature").className).not.toMatch(/text-heat/);
  // One mode is no choice to make.
  expect(screen.queryByRole("radiogroup", { name: "Mode" })).toBeNull();
  expect(climateUi.icon(host.entity(CLIMATE))).toBe(ThermometerSimpleIcon);
});

test("a climate with the fewest fields has no stepper, no modes and no marks", () => {
  show(BARE, "max", { device: null });
  expect(screen.getByText("—")).toBeTruthy();
  expect(screen.getByText("Not reported yet")).toBeTruthy();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(screen.queryByRole("radiogroup")).toBeNull();
  expect(screen.queryByRole("list")).toBeNull();
});

test("rapid taps show at once and send one call once they stop", () => {
  show(HALL, "default");
  for (let i = 0; i < 3; i++) fireEvent.click(button("Raise"));
  expect(shown()).toBe("22.5 °C");
  act(() => vi.advanceTimersByTime(SEND_AFTER_MS - 1));
  expect(sent()).toEqual([]);
  act(() => vi.advanceTimersByTime(1));
  expect(sent()).toEqual([
    { op: "zigbee.climate.set", args: { heating_setpoint: 22.5 } },
  ]);
  expect(shown()).toBe("22.5 °C");
  expect(screen.getByRole("status", { name: "Sending" })).toBeTruthy();
});

test("a tap that waits while the mode turns to cooling still sets the heating", () => {
  show(HALL, "max");
  fireEvent.click(button("Raise"));
  fireEvent.click(
    within(screen.getByRole("radiogroup", { name: "Mode" })).getByRole(
      "radio",
      { name: "Cool" },
    ),
  );
  act(() => vi.advanceTimersByTime(SEND_AFTER_MS));
  expect(sent()).toEqual([
    { op: "zigbee.climate.set", args: { system_mode: "cool" } },
    { op: "zigbee.climate.set", args: { heating_setpoint: 21.5 } },
  ]);
  expect(shown("Cool to")).toBe("25.0 °C");
});

test("taps that come back to the setpoint send nothing", () => {
  show(HALL, "default");
  fireEvent.click(button("Raise"));
  fireEvent.click(button("Lower"));
  act(() => vi.advanceTimersByTime(SEND_AFTER_MS));
  expect(sent()).toEqual([]);
});

test("the stepper stops at the range's bounds, on its grid of steps", () => {
  show(RADIATOR, "default");
  expect(button("Raise").disabled).toBe(false);
  fireEvent.click(button("Raise"));
  expect(shown("Target temperature")).toBe("30.0 °C");
  expect(button("Raise").disabled).toBe(true);
  act(() => vi.advanceTimersByTime(SEND_AFTER_MS));
  expect(sent()).toEqual([
    { op: "zigbee.climate.set", args: { heating_setpoint: 30 } },
  ]);
});

test("the keyboard steps the target, and Home and End go to its bounds at once", () => {
  show(HALL, "default");
  fireEvent.keyDown(target(), { key: "ArrowDown" });
  fireEvent.keyDown(target(), { key: "ArrowDown" });
  expect(target().getAttribute("aria-valuenow")).toBe("20");
  expect(target().getAttribute("aria-valuetext")).toBe("20.0 °C");
  fireEvent.keyDown(target(), { key: "End" });
  expect(sent()).toEqual([
    { op: "zigbee.climate.set", args: { heating_setpoint: 30 } },
  ]);
  act(() => vi.advanceTimersByTime(SEND_AFTER_MS));
  expect(sent()).toHaveLength(1);
});

test("a view that closes before the taps stop still sends the last of them", () => {
  const view = show(HALL, "default");
  fireEvent.click(button("Lower"));
  view.unmount();
  expect(sent()).toEqual([
    { op: "zigbee.climate.set", args: { heating_setpoint: 20.5 } },
  ]);
});

test("a refused setpoint goes back to the one the device keeps", async () => {
  show(HALL, "default");
  fireEvent.click(button("Raise"));
  act(() => vi.advanceTimersByTime(SEND_AFTER_MS));
  await act(async () => calls[0]!.reject("Hall did not answer"));
  expect(shown()).toBe("21.0 °C");
  expect(host.notices).toEqual(["Error: Hall did not answer"]);
  expect(screen.queryByRole("status", { name: "Sending" })).toBeNull();
});

test("a mode shows at once, and goes back when refused", async () => {
  show(HALL, "max");
  const modes = screen.getByRole("radiogroup", { name: "Mode" });
  fireEvent.click(within(modes).getByRole("radio", { name: "Off" }));
  expect(sent()).toEqual([
    { op: "zigbee.climate.set", args: { system_mode: "off" } },
  ]);
  expect(screen.getAllByText("Off").length).toBeGreaterThan(1);
  await act(async () => calls[0]!.reject());
  expect(screen.getByText("Heating")).toBeTruthy();
});

test("the detail sets each setpoint, mode, preset and fan mode the thermostat takes", () => {
  show(HALL);
  expect(target("Heat to")).toBeTruthy();
  // The second setpoint has its slider alone.
  expect(screen.queryByRole("spinbutton", { name: "Cool to" })).toBeNull();
  expect(screen.getAllByRole("slider").map((s) => s.ariaLabel)).toEqual([
    "Heat to",
    "Cool to",
  ]);
  fireEvent.click(
    within(screen.getByRole("radiogroup", { name: "Preset" })).getByRole(
      "radio",
      { name: "Eco" },
    ),
  );
  fireEvent.click(
    within(screen.getByRole("radiogroup", { name: "Fan" })).getByRole("radio", {
      name: "High",
    }),
  );
  fireEvent.keyDown(screen.getByRole("slider", { name: "Cool to" }), {
    key: "ArrowRight",
  });
  expect(sent()).toEqual([
    { op: "zigbee.climate.set", args: { preset: "eco" } },
    { op: "zigbee.climate.set", args: { fan_mode: "high" } },
    { op: "zigbee.climate.set", args: { cooling_setpoint: 25.5 } },
  ]);
});

test("the detail lists the thermostat's valve, window and child lock", () => {
  show(HALL);
  const status = within(screen.getByRole("list", { name: "Status" }));
  const tiles = status.getAllByRole("listitem").map((tile) => tile.textContent);
  expect(tiles).toEqual(["Valve opening62%", "WindowOpen", "Child lockOn"]);
  const facts = within(screen.getByRole("list", { name: "Device" }));
  expect(facts.getByText("78%")).toBeTruthy();
});

test("the marks show an open window, the valve and a child lock", () => {
  show(HALL, "max");
  const marks = within(screen.getByRole("list", { name: "Status" }));
  expect(marks.getAllByRole("listitem").map((m) => m.textContent)).toEqual([
    "Valve 62%",
    "Window open",
    "Child lock",
  ]);
});

test("a keypad lockout locks against children unless it is unlocked", () => {
  const withLockout = (value: string): DeviceState => ({
    ...DEVICE,
    values: [],
    config: [lockValue("keypad_lockout", value)],
  });
  const childLock = () =>
    within(screen.getByRole("list", { name: "Status" }))
      .getAllByRole("listitem")
      .map((tile) => tile.textContent)
      .find((text) => text?.startsWith("Child lock"));
  const view = show(RADIATOR, "detail", { device: withLockout("lock1") });
  expect(childLock()).toBe("Child lockOn");
  view.unmount();
  show(RADIATOR, "detail", { device: withLockout("unlock") });
  expect(childLock()).toBe("Child lockOff");
});

test("the detail charts the room's temperature", async () => {
  show(HALL);
  await act(async () => undefined);
  expect(queried).toHaveLength(1);
  const [op, args] = queried[0]!;
  expect(op).toBe("zigbee.climate.history");
  expect(args).toMatchObject({ field: "local_temperature" });
  expect(screen.getByText("History")).toBeTruthy();
});

test("a climate that stores nothing has no history", () => {
  show(BARE);
  expect(screen.queryByText("History")).toBeNull();
  expect(queried).toEqual([]);
});

test("a low battery and a weak link mark a small card", () => {
  show(HALL, "min", { device: { ...DEVICE, battery: 15, link_quality: 30 } });
  expect(screen.getByRole("img", { name: "Battery low: 15%" })).toBeTruthy();
  expect(
    screen.getByRole("img", { name: "Weak link to the network" }),
  ).toBeTruthy();
});

test("an unavailable climate says when it was last seen, and its controls wait", () => {
  const offline: Partial<Entity> = {
    state: { value: { ...HALL }, status: "offline", at: 0 },
  };
  const view = show(HALL, "max", { extra: offline });
  expect(
    screen.getAllByText("Unavailable, last seen 2 minutes ago").length,
  ).toBeGreaterThan(0);
  expect(button("Raise").disabled).toBe(true);
  expect(target().getAttribute("aria-disabled")).toBe("true");
  fireEvent.keyDown(target(), { key: "ArrowUp" });
  act(() => vi.advanceTimersByTime(SEND_AFTER_MS));
  expect(sent()).toEqual([]);
  view.unmount();
  show(HALL, "detail", { extra: offline });
  for (const name of ["Mode", "Preset", "Fan"])
    for (const radio of within(
      screen.getByRole("radiogroup", { name }),
    ).getAllByRole("radio"))
      expect((radio as HTMLButtonElement).disabled).toBe(true);
});

test("a climate reads in Greek", () => {
  show(HALL, "default");
  act(() => host.setLocale("el"));
  expect(screen.getByText("Θερμαίνει")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Αύξηση" })).toBeTruthy();
});

test("a climate is toned warm while it heats and cold while it cools; idle or off, none", () => {
  const tone = climateUi.tone!;
  const at = (value: Partial<ClimateState>) =>
    tone(entity(CLIMATE, "zigbee.climate", { ...HALL, ...value }));
  const heating = at({});
  const cooling = at({ system_mode: "cool", running_state: "cool" });
  expect(heating).not.toBeNull();
  expect(cooling).not.toBeNull();
  expect(cooling).not.toEqual(heating);
  expect(at({ running_state: "idle" })).toBeNull();
  expect(at({ system_mode: "off" })).toBeNull();
  expect(at({ running_state: null })).toBeNull();
});
