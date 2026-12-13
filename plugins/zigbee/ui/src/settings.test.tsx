import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { type Entity, ResponsiveDialog } from "@shelter/sdk";
import { Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DEVICE, FULL } from "./device.fixtures";
import ZigbeeUi from "./index";
import { SAVE_AFTER_MS } from "./DeviceSettings";
import { checkNumber } from "./settings";
import type { DeviceState, DeviceValue, Expose } from "./types.gen";
import { NumberSlider } from "./NumberControl";

const value = (expose: Expose, value?: unknown): DeviceValue => ({
  expose,
  value,
});

const OFFSET: Expose = {
  type: "numeric",
  name: "regulation_setpoint_offset",
  label: "Regulation setpoint offset",
  property: "regulation_setpoint_offset",
  access: 7,
  category: "config",
  description: "Offset in steps of *0.1 °C*.",
  unit: "°C",
  value_min: -2.5,
  value_max: 2.5,
  value_step: 0.1,
};
const RELOCK: Expose = {
  type: "numeric",
  name: "auto_relock_time",
  label: "Auto relock time",
  property: "auto_relock_time",
  access: 7,
  category: "config",
  description:
    "The number of seconds to wait after unlocking a lock before it relocks.",
  unit: "s",
  value_min: 0,
  value_max: 3600,
};
const STARTUP: Expose = {
  type: "numeric",
  name: "color_temp_startup",
  label: "Color temp startup",
  property: "color_temp_startup",
  access: 7,
  category: "config",
  unit: "mired",
  value_min: 153,
  value_max: 500,
  presets: [
    { name: "coolest", value: 153 },
    { name: "previous", value: 65535 },
  ],
};
const ORIENTATION: Expose = {
  type: "binary",
  name: "thermostat_orientation",
  label: "Thermostat orientation",
  property: "thermostat_orientation",
  access: 7,
  category: "config",
  value_on: "vertical",
  value_off: "horizontal",
};
const NIGHT: Expose = {
  type: "binary",
  name: "led_disabled_night",
  property: "led_disabled_night",
  access: 7,
  category: "config",
  value_on: true,
  value_off: false,
};
const LOCKOUT: Expose = {
  type: "enum",
  name: "keypad_lockout",
  label: "Keypad lockout",
  property: "keypad_lockout",
  access: 7,
  category: "config",
  values: ["unlock", "lock"],
};
const DAY: Expose = {
  type: "enum",
  name: "day_of_week",
  label: "Day of week",
  property: "day_of_week",
  access: 7,
  category: "config",
  values: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday"],
};
const TRIGGER: Expose = {
  type: "text",
  name: "trigger_time",
  label: "Trigger time",
  property: "trigger_time",
  access: 7,
  category: "config",
};
const VOLUME: Expose = {
  type: "enum",
  name: "sound_volume",
  label: "Sound volume",
  property: "sound_volume",
  access: 7,
  values: ["silent_mode", "low_volume", "high_volume"],
};
const ESTIMATE: Expose = {
  type: "numeric",
  name: "load_estimate",
  label: "Load estimate",
  property: "load_estimate",
  access: 5,
  value_min: -8000,
  value_max: 3600,
};
const TEMPERATURE: Expose = {
  type: "numeric",
  name: "device_temperature",
  label: "Device temperature",
  property: "device_temperature",
  access: 1,
  category: "diagnostic",
  unit: "°C",
};
const BATTERY_LOW: Expose = {
  type: "binary",
  name: "battery_low",
  label: "Battery low",
  property: "battery_low",
  access: 1,
  category: "diagnostic",
  value_on: true,
  value_off: false,
};

const SETTINGS: DeviceState = {
  ...FULL,
  writable: [
    "auto_relock_time",
    "color_temp_startup",
    "day_of_week",
    "identify",
    "keypad_lockout",
    "led_disabled_night",
    "regulation_setpoint_offset",
    "sound_volume",
    "thermostat_orientation",
    "trigger_time",
  ],
  config: [
    value(OFFSET, 0.5),
    value(RELOCK, 30),
    value(STARTUP, 65535),
    value(ORIENTATION, "horizontal"),
    value(NIGHT, true),
    value(LOCKOUT, "unlock"),
    value(DAY),
    value(TRIGGER, "14:30"),
    // The detail's Maintenance has it as an action.
    value({
      type: "enum",
      name: "identify",
      property: "identify",
      access: 2,
      category: "config",
      values: ["identify"],
    }),
  ],
  values: [
    value(VOLUME, "low_volume"),
    value(ESTIMATE, -120),
    value(TEMPERATURE, 31.5),
    value(BATTERY_LOW, false),
  ],
};

let host: ReturnType<typeof fakeHost>;
const sent = () => host.calls.map(({ op, args }) => ({ op, args }));

afterEach(() => {
  vi.useRealTimers();
});

const show = (
  state: DeviceState = SETTINGS,
  more: {
    role?: "owner" | "guest";
    extra?: Partial<Entity>;
    at?: string;
  } = {},
) => {
  host = fakeHost(
    [
      entity(
        DEVICE,
        "zigbee.device",
        { ...state },
        { name: "Study", ...more.extra },
      ),
    ],
    { role: more.role ?? "owner" },
  );
  render(
    <ResponsiveDialog open onOpenChange={() => undefined} title="Study">
      <Detail ui={ZigbeeUi} id={DEVICE} at={more.at} />
    </ResponsiveDialog>,
  );
};
const section = (name: string) => screen.getByRole("region", { name });
const field = (name: string) => screen.getByRole("group", { name });
const input = (name: string) =>
  screen.getByRole("textbox", { name }) as HTMLInputElement;

test("the settings, the controls and the values each have a section; diagnostics fold", () => {
  show();
  const settings = section("Settings");
  expect(
    within(settings)
      .getAllByText(/./, { selector: "label" })
      .map((label) => label.textContent),
  ).toEqual([
    "Regulation setpoint offset",
    "Auto relock time",
    "Color temp startup",
    "Thermostat orientation",
    "Led disabled night",
    "Keypad lockout",
    "Day of week",
    "Trigger time",
  ]);
  // A short range is a slider beside its input, a long one an input between steps.
  expect(
    within(settings).getByRole("slider", {
      name: "Regulation setpoint offset",
    }),
  ).toBeTruthy();
  expect(input("Regulation setpoint offset").value).toBe("0.5");
  expect(
    within(field("Regulation setpoint offset")).getByText("°C"),
  ).toBeTruthy();
  expect(field("Regulation setpoint offset").textContent).toContain(
    "From -2.5 to 2.5 °C · steps of 0.1 · Offset in steps of 0.1 °C.",
  );
  expect(
    within(field("Auto relock time")).getByRole("button", {
      name: "Raise Auto relock time",
    }),
  ).toBeTruthy();
  // The switch shows the device's own word for a value that is not on or off.
  const orientation = screen.getByRole("switch", {
    name: "Thermostat orientation",
  });
  expect(orientation.getAttribute("aria-checked")).toBe("false");
  expect(field("Thermostat orientation").textContent).toContain("Horizontal");
  expect(
    screen
      .getByRole("switch", { name: "Led disabled night" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  // A few choices are a row of them, more a select; none yet is said so.
  const lockout = screen.getByRole("radiogroup", { name: "Keypad lockout" });
  expect(
    within(lockout)
      .getByRole("radio", { name: "Unlock" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  // Not reported yet: no day is picked.
  expect(
    within(field("Day of week")).queryByRole("radio", { checked: true }),
  ).toBeNull();
  expect(input("Trigger time").value).toBe("14:30");
  // A preset outside the range is the one chosen.
  const presets = screen.getByRole("radiogroup", {
    name: "Presets of Color temp startup",
  });
  expect(
    within(presets)
      .getByRole("radio", { name: "Previous" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  // Identify is an action of its own.
  expect(screen.queryByText("Identify", { selector: "label" })).toBeNull();

  expect(
    within(section("Controls")).getByRole("radiogroup", {
      name: "Sound volume",
    }).textContent,
  ).toBe("Silent modeLow volumeHigh volume");
  expect(within(section("Readings")).getByRole("list").textContent).toBe(
    "Load estimate-120",
  );
  const diagnostics = section("Diagnostics");
  const fold = within(diagnostics).getByRole("button", {
    name: /Diagnostics/,
  });
  expect(fold.getAttribute("aria-expanded")).toBe("false");
  expect(fold.textContent).toBe("DiagnosticsValues: 2");
  expect(within(diagnostics).queryByRole("list")).toBeNull();
  fireEvent.click(fold);
  expect(within(diagnostics).getByRole("list").textContent).toBe(
    "Device temperature31.5 °CBattery lowNo",
  );
});

test("opened at a value, the detail shows its field focused, named by its label", () => {
  show(SETTINGS, { at: "sound_volume" });
  const volume = field("Sound volume");
  expect(document.activeElement).toBe(volume);
  expect(volume.getAttribute("aria-labelledby")).toBe(
    within(volume).getByText("Sound volume").id,
  );
});

test("opened at a read-only value, or by a guest, the detail focuses its sheet, no field", () => {
  // Where the sheet put it as it opened: on the sheet.
  show(SETTINGS, { at: "device_temperature" });
  expect(document.activeElement).toBe(screen.getByRole("dialog"));
  cleanup();
  show(SETTINGS, { at: "sound_volume", role: "guest" });
  expect(document.activeElement).toBe(screen.getByRole("dialog"));
});

test("a switch sends the device's own value, says it saves, then that it saved", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  show();
  const orientation = screen.getByRole("switch", {
    name: "Thermostat orientation",
  });
  fireEvent.click(orientation);
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_value",
      args: { property: "thermostat_orientation", value: "vertical" },
    },
  ]);
  // Shown at once.
  expect(orientation.getAttribute("aria-checked")).toBe("true");
  expect(field("Thermostat orientation").textContent).toContain("Vertical");
  expect(
    within(field("Thermostat orientation")).getByRole("status").textContent,
  ).toBe("Saving…");
  await act(async () => host.calls[0]!.resolve(null));
  const note = within(field("Thermostat orientation")).getByRole("status");
  expect(note.textContent).toBe("Saved");
  act(() => vi.advanceTimersByTime(2000));
  expect(note.textContent).toBe("");
});

test("a failed save puts the value back and says why", async () => {
  show();
  const lockout = screen.getByRole("radiogroup", { name: "Keypad lockout" });
  fireEvent.click(within(lockout).getByRole("radio", { name: "Lock" }));
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_value",
      args: { property: "keypad_lockout", value: "lock" },
    },
  ]);
  expect(
    within(lockout)
      .getByRole("radio", { name: "Lock" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  await act(async () => host.calls[0]!.reject("the device did not answer"));
  expect(
    within(lockout)
      .getByRole("radio", { name: "Unlock" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  const keypad = field("Keypad lockout");
  expect(within(keypad).getByRole("status").textContent).toBe("Not saved");
  expect(within(keypad).getByRole("alert").textContent).toBe(
    "the device did not answer",
  );
  expect(keypad.getAttribute("data-invalid")).toBe("true");
});

test("a number out of range or not a number is refused as the hub refuses it, and Escape puts it back", () => {
  show();
  const relock = input("Auto relock time");
  fireEvent.change(relock, { target: { value: "3601" } });
  expect(relock.getAttribute("aria-invalid")).toBe("true");
  expect(within(field("Auto relock time")).getByRole("alert").textContent).toBe(
    "Out of range: From 0 to 3600 s",
  );
  fireEvent.blur(relock);
  fireEvent.keyDown(relock, { key: "Enter" });
  expect(sent()).toEqual([]);
  fireEvent.change(relock, { target: { value: "0x10" } });
  expect(within(field("Auto relock time")).getByRole("alert").textContent).toBe(
    "Enter a number",
  );
  fireEvent.keyDown(relock, { key: "Escape" });
  expect(relock.value).toBe("30");
  expect(within(field("Auto relock time")).queryByRole("alert")).toBeNull();
  // Escape went to the field: the detail stays.
  expect(screen.getByRole("dialog", { name: "Study" })).toBeTruthy();
  expect(sent()).toEqual([]);
});

test("a number saves on Enter or on leaving its input, and not when it is the same", async () => {
  show();
  const relock = input("Auto relock time");
  fireEvent.change(relock, { target: { value: "30" } });
  fireEvent.blur(relock);
  expect(sent()).toEqual([]);
  fireEvent.change(relock, { target: { value: " 3600 " } });
  fireEvent.keyDown(relock, { key: "Enter" });
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_value",
      args: { property: "auto_relock_time", value: 3600 },
    },
  ]);
  expect(relock.value).toBe("3600");
  expect(relock.readOnly).toBe(true);
  await act(async () => host.calls[0]!.resolve(null));
  expect(relock.readOnly).toBe(false);
  // At its top, it has no step up.
  expect(
    (
      screen.getByRole("button", {
        name: "Raise Auto relock time",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});

test("steps gather into one save once they stop", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  show();
  const raise = screen.getByRole("button", { name: "Raise Auto relock time" });
  fireEvent.click(raise);
  fireEvent.click(raise);
  fireEvent.keyDown(input("Auto relock time"), { key: "ArrowUp" });
  expect(input("Auto relock time").value).toBe("33");
  act(() => vi.advanceTimersByTime(SAVE_AFTER_MS - 1));
  expect(sent()).toEqual([]);
  act(() => vi.advanceTimersByTime(1));
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_value",
      args: { property: "auto_relock_time", value: 33 },
    },
  ]);
});

test("the arrows step no number while it saves", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  show();
  const relock = input("Auto relock time");
  fireEvent.change(relock, { target: { value: "60" } });
  fireEvent.keyDown(relock, { key: "Enter" });
  fireEvent.keyDown(relock, { key: "ArrowUp" });
  fireEvent.keyDown(relock, { key: "ArrowUp" });
  act(() => vi.advanceTimersByTime(SAVE_AFTER_MS));
  expect(relock.value).toBe("60");
  expect(host.calls).toHaveLength(1);
  await act(async () => host.calls[0]!.resolve(null));
  fireEvent.keyDown(relock, { key: "ArrowUp" });
  expect(relock.value).toBe("61");
});

test("the stepper's buttons step no number while it saves", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  show();
  const relock = input("Auto relock time");
  const raise = screen.getByRole("button", { name: "Raise Auto relock time" });
  fireEvent.change(relock, { target: { value: "60" } });
  fireEvent.keyDown(relock, { key: "Enter" });
  expect(raise.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(raise);
  fireEvent.click(raise);
  expect(relock.value).toBe("60");
  act(() => vi.advanceTimersByTime(SAVE_AFTER_MS));
  expect(relock.value).toBe("60");
  expect(host.calls).toHaveLength(1);
  await act(async () => host.calls[0]!.resolve(null));
  expect(raise.getAttribute("aria-disabled")).toBeNull();
  fireEvent.click(raise);
  expect(relock.value).toBe("61");
});

test("the slider steps no number while it saves", async () => {
  show();
  const slider = screen.getByRole("slider", {
    name: "Regulation setpoint offset",
  });
  fireEvent.keyDown(slider, { key: "ArrowLeft" });
  fireEvent.keyDown(slider, { key: "ArrowLeft" });
  expect(slider.getAttribute("aria-valuenow")).toBe("0.4");
  expect(host.calls).toHaveLength(1);
  await act(async () => host.calls[0]!.resolve(null));
  fireEvent.keyDown(slider, { key: "ArrowLeft" });
  expect(sent().map(({ args }) => args)).toEqual([
    { property: "regulation_setpoint_offset", value: 0.4 },
    { property: "regulation_setpoint_offset", value: 0.3 },
  ]);
});

test("a slider saves when it is let go, on its step", () => {
  show();
  const slider = screen.getByRole("slider", {
    name: "Regulation setpoint offset",
  });
  fireEvent.keyDown(slider, { key: "ArrowLeft" });
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_value",
      args: { property: "regulation_setpoint_offset", value: 0.4 },
    },
  ]);
});

test("a preset outside the range is taken, as the hub takes it", () => {
  show({
    ...SETTINGS,
    config: [value(STARTUP, 250)],
  });
  const presets = screen.getByRole("radiogroup", {
    name: "Presets of Color temp startup",
  });
  fireEvent.click(within(presets).getByRole("radio", { name: "Previous" }));
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_value",
      args: { property: "color_temp_startup", value: 65535 },
    },
  ]);
});

test("a choice and a text save what is chosen and typed; Escape puts the text back", () => {
  show();
  const trigger = input("Trigger time");
  fireEvent.change(trigger, { target: { value: "06:00" } });
  fireEvent.keyDown(trigger, { key: "Escape" });
  expect(trigger.value).toBe("14:30");
  fireEvent.change(trigger, { target: { value: "" } });
  fireEvent.blur(trigger);
  fireEvent.click(
    within(field("Day of week")).getByRole("radio", { name: "Tuesday" }),
  );
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_value",
      args: { property: "trigger_time", value: "" },
    },
    {
      op: "zigbee.device.set_value",
      args: { property: "day_of_week", value: "tuesday" },
    },
  ]);
});

test("a guest sees the values, not their controls", () => {
  show(SETTINGS, { role: "guest" });
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.queryByRole("slider")).toBeNull();
  expect(
    within(section("Settings"))
      .getAllByRole("listitem")
      .map((row) => row.textContent),
  ).toEqual([
    "Regulation setpoint offset0.5 °C",
    "Auto relock time30 s",
    "Color temp startupPrevious",
    "Thermostat orientationHorizontal",
    "Led disabled nightYes",
    "Keypad lockoutUnlock",
    "Day of week—",
    "Trigger time14:30",
  ]);
  expect(within(section("Controls")).getByRole("list").textContent).toBe(
    "Sound volumeLow volume",
  );
});

test("an unavailable device keeps its settings, says why they wait, and takes no change", () => {
  show(SETTINGS, {
    extra: { state: { value: { ...SETTINGS }, status: "offline", at: 0 } },
  });
  expect(
    within(section("Settings")).getByText(
      "Unavailable: its settings change once it is back.",
    ),
  ).toBeTruthy();
  expect(input("Auto relock time").disabled).toBe(true);
  expect(
    (
      screen.getByRole("switch", {
        name: "Led disabled night",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    screen
      .getByRole("slider", { name: "Regulation setpoint offset" })
      .getAttribute("data-disabled"),
  ).toBe("");
  for (const radio of within(
    screen.getByRole("radiogroup", { name: "Keypad lockout" }),
  ).getAllByRole("radio"))
    expect((radio as HTMLButtonElement).disabled).toBe(true);
});

test("a device with no settings has no sections", () => {
  show(FULL);
  expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Controls" })).toBeNull();
});

test("a number is checked as the hub's check_value checks it", () => {
  expect(checkNumber(OFFSET, -2.5)).toBeNull();
  expect(checkNumber(OFFSET, 2.6)).toEqual({ key: "settings.outOfRange" });
  // A preset outside the range, and a number with no range.
  expect(checkNumber(STARTUP, 65535)).toBeNull();
  expect(checkNumber(TEMPERATURE, -40)).toBeNull();
});

test("a control keeps the focus while its value saves", () => {
  show();
  const night = screen.getByRole("switch", { name: "Led disabled night" });
  night.focus();
  fireEvent.click(night);
  expect(sent()).toHaveLength(1);
  expect((night as HTMLButtonElement).disabled).toBe(false);
  expect(document.activeElement).toBe(night);
});

test("a number takes a decimal comma, and its range reads as it is typed", () => {
  host = fakeHost(
    [entity(DEVICE, "zigbee.device", { ...SETTINGS }, { name: "Study" })],
    { role: "owner", locale: "el" },
  );
  render(<Detail ui={ZigbeeUi} id={DEVICE} />);
  const offset = screen.getByRole("textbox", {
    name: "Regulation setpoint offset",
  }) as HTMLInputElement;
  expect(offset.value).toBe("0,5");
  expect(
    screen.getByRole("group", { name: "Auto relock time" }).textContent,
  ).toContain("Από 0 έως 3600 s");
  fireEvent.change(offset, { target: { value: "-1,5" } });
  fireEvent.keyDown(offset, { key: "Enter" });
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_value",
      args: { property: "regulation_setpoint_offset", value: -1.5 },
    },
  ]);
});

test("a value the hub would refuse leaves the slider where it was", () => {
  show();
  const offset = input("Regulation setpoint offset");
  const slider = screen.getByRole("slider", {
    name: "Regulation setpoint offset",
  });
  fireEvent.change(offset, { target: { value: "3" } });
  expect(slider.getAttribute("aria-valuenow")).toBe("0.5");
  fireEvent.change(offset, { target: { value: "2" } });
  expect(slider.getAttribute("aria-valuenow")).toBe("2");
});

test("steps that wait are saved when the view closes first", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  show();
  fireEvent.click(
    screen.getByRole("button", { name: "Raise Auto relock time" }),
  );
  cleanup();
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_value",
      args: { property: "auto_relock_time", value: 31 },
    },
  ]);
});

test("a long description folds to its start, and More shows the rest", () => {
  const long = "A long description of the value. ".repeat(6).trim();
  show({ ...SETTINGS, config: [value({ ...RELOCK, description: long })] });
  const help = within(field("Auto relock time")).getByText(/A long/);
  expect(help.className).toContain("line-clamp-2");
  const more = screen.getByRole("button", { name: "More" });
  expect(more.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(more);
  expect(help.className).not.toContain("line-clamp-2");
  expect(screen.getByRole("button", { name: "Less" })).toBeTruthy();
});

test("only the latest save of a field says how it went", async () => {
  show();
  const night = screen.getByRole("switch", { name: "Led disabled night" });
  fireEvent.click(night);
  fireEvent.click(night);
  expect(sent()).toHaveLength(2);
  const note = within(field("Led disabled night")).getByRole("status");
  await act(async () => host.calls[1]!.resolve(null));
  expect(note.textContent).toBe("Saved");
  await act(async () => host.calls[0]!.reject("too late"));
  expect(note.textContent).toBe("Saved");
  expect(within(field("Led disabled night")).queryByRole("alert")).toBeNull();
});

test("a choice shows a value the device reports outside its choices, not to pick", () => {
  show({ ...SETTINGS, config: [value(DAY, "holiday")] });
  const holiday = within(field("Day of week")).getByRole<HTMLButtonElement>(
    "radio",
    { checked: true },
  );
  expect(holiday.textContent).toBe("Holiday");
  expect(holiday.disabled).toBe(true);
});

test("a number shows the precision the device reports", () => {
  show({ ...SETTINGS, config: [value(RELOCK, 21.5)] });
  expect(input("Auto relock time").value).toBe("21.5");
});

const PRECISION: Expose = {
  type: "numeric",
  name: "power_precision",
  label: "Power precision",
  property: "power_precision",
  access: 2,
  value_min: 0,
  value_max: 3,
};

beforeEach(() => {
  fakeHost();
});

function Field({
  value,
  disabled = false,
  onSlide = () => undefined,
}: {
  value: number | null;
  disabled?: boolean;
  onSlide?(value: number): void;
}) {
  return (
    <>
      <span id="label">Power precision</span>
      <NumberSlider
        expose={PRECISION}
        label="Power precision"
        labelId="label"
        value={value}
        disabled={disabled}
        saving={false}
        onSlide={onSlide}
        onSlid={() => undefined}
      />
      <input aria-label="Typed" />
    </>
  );
}

const slider = () => screen.getByRole("slider", { name: "Power precision" });
const frame = () =>
  act(() => new Promise((done) => requestAnimationFrame(() => done(null))));

test("a set from the bare track that brings no value leaves the focus alone when a value comes later", async () => {
  const { rerender } = render(<Field value={null} />);
  slider().getBoundingClientRect = () => new DOMRect(0, 0, 300, 16);

  fireEvent.pointerDown(slider(), { clientX: 190, pointerId: 1 });
  fireEvent.keyDown(slider(), { key: "ArrowRight" });
  const typed = screen.getByRole("textbox", { name: "Typed" });
  typed.focus();
  rerender(<Field value={2} />);
  await frame();

  expect(document.activeElement).toBe(typed);
});

test("a disabled bare track ignores a click and a key", () => {
  const slide = vi.fn();
  render(<Field value={null} disabled onSlide={slide} />);
  const track = slider();
  track.getBoundingClientRect = () => new DOMRect(0, 0, 300, 16);

  fireEvent.pointerDown(track, { clientX: 190, pointerId: 1 });
  fireEvent.keyDown(track, { key: "ArrowRight" });
  fireEvent.keyDown(track, { key: "End" });

  expect(slide).not.toHaveBeenCalled();
  expect(track.getAttribute("aria-disabled")).toBe("true");
  expect(track.hasAttribute("tabindex")).toBe(false);
});
