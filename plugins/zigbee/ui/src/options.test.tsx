import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { OpenPageContext, ResponsiveDialog, type Entity } from "@shelter/sdk";
import { Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import { DEVICE, FULL } from "./device.fixtures";
import ZigbeeUi from "./index";
import type { DeviceState, DeviceValue, Expose } from "./types.gen";

const value = (expose: Expose, value?: unknown): DeviceValue => ({
  expose,
  value,
});

// As zigbee-herdsman-converters gives a metered plug's and a light's options (`access` 2:
// Zigbee2MQTT takes them, nothing reports them).
const CALIBRATION: Expose = {
  type: "numeric",
  name: "power_calibration",
  label: "Power calibration",
  property: "power_calibration",
  access: 2,
  description:
    "Calibrates the power value (percentual offset), takes into effect on next report of device.",
  unit: "%",
};
const PRECISION: Expose = {
  type: "numeric",
  name: "power_precision",
  label: "Power precision",
  property: "power_precision",
  access: 2,
  description:
    "Number of digits after decimal point for power, takes into effect on next report of device. This option can only decrease the precision, not increase it.",
  value_min: 0,
  value_max: 3,
};
const STATE_ACTION: Expose = {
  type: "binary",
  name: "state_action",
  label: "State action",
  property: "state_action",
  access: 2,
  description:
    "State actions will also be published as 'action' when true (default false).",
  value_on: true,
  value_off: false,
};
const EFFECT_MODE: Expose = {
  type: "enum",
  name: "effect_color_mode",
  label: "Effect color mode",
  property: "effect_color_mode",
  access: 2,
  description:
    "Controls what happens when color is changed while an effect is active.",
  values: ["stop", "update"],
};

// Options of other kinds, in the shape of a remote's composite and a motion sensor's list,
// without their descriptions. The text stands for any text option.
const TOPIC: Expose = {
  type: "text",
  name: "custom_topic",
  label: "Custom topic",
  property: "custom_topic",
  access: 2,
};
const BRIGHTNESS: Expose = {
  type: "composite",
  name: "simulated_brightness",
  label: "Simulated brightness",
  property: "simulated_brightness",
  access: 2,
  features: [
    {
      type: "numeric",
      name: "delta",
      label: "Delta",
      property: "delta",
      access: 2,
      value_min: 0,
    },
    {
      type: "numeric",
      name: "interval",
      label: "Interval",
      property: "interval",
      access: 2,
      unit: "ms",
      value_min: 0,
    },
  ],
};
const NO_OCCUPANCY: Expose = {
  type: "list",
  name: "no_occupancy_since",
  label: "No occupancy since",
  property: "no_occupancy_since",
  access: 2,
  item_type: { type: "numeric", name: "time", label: "Time", access: 3 },
};

const OPTIONS: DeviceState = {
  ...FULL,
  options: [
    value(CALIBRATION, 2.5),
    value(PRECISION),
    value(STATE_ACTION),
    value(EFFECT_MODE, "stop"),
  ],
};

let host: ReturnType<typeof fakeHost>;
const sent = () => host.calls.map(({ op, args }) => ({ op, args }));

let pagesOpened: { page: string; path: string[] | undefined }[];

const show = (
  state: DeviceState = OPTIONS,
  more: { role?: "owner" | "guest"; extra?: Partial<Entity> } = {},
) => {
  pagesOpened = [];
  host = fakeHost(
    [
      entity(
        DEVICE,
        "zigbee.device",
        { ...state },
        { name: "Washer", ...more.extra },
      ),
    ],
    { role: more.role ?? "owner" },
  );
  render(
    <OpenPageContext
      value={(page, path) => void pagesOpened.push({ page, path })}
    >
      <ResponsiveDialog open onOpenChange={() => undefined} title="Washer">
        <Detail ui={ZigbeeUi} id={DEVICE} />
      </ResponsiveDialog>
    </OpenPageContext>,
  );
};
const options = () =>
  screen.getByRole("region", { name: "Zigbee2MQTT options" });
const input = (name: string) =>
  within(options()).getByRole("textbox", { name }) as HTMLInputElement;
const slider = (name: string) =>
  within(options()).getByRole("slider", { name });
const radio = (group: string, name: string) =>
  within(within(options()).getByRole("radiogroup", { name: group })).getByRole(
    "radio",
    { name },
  );
const checked = (group: string, name: string) =>
  radio(group, name).getAttribute("aria-checked") === "true";

test("the options are a section of their own, each with what it does; one not set takes the default", () => {
  show();
  const section = options();
  expect(
    within(section).getByText(
      "How Zigbee2MQTT handles this device. Default, or an empty field, keeps Zigbee2MQTT's own value.",
    ),
  ).toBeTruthy();
  expect(input("Power calibration").value).toBe("2.5");
  expect(
    within(screen.getByRole("group", { name: "Power calibration" })).getByText(
      /Calibrates the power value/,
    ),
  ).toBeTruthy();
  expect(within(section).getByText("%")).toBeTruthy();
  // Not set: the input is empty, and says that the default holds.
  expect(input("Power precision").value).toBe("");
  expect(input("Power precision").placeholder).toBe("Default");
  // A binary option may also be left to the default: a choice of three.
  expect(
    within(within(section).getByRole("radiogroup", { name: "State action" }))
      .getAllByRole("radio")
      .map((choice) => choice.textContent),
  ).toEqual(["Default", "On", "Off"]);
  expect(checked("State action", "Default")).toBe(true);
  expect(checked("Effect color mode", "Stop")).toBe(true);
  expect(within(section).queryByRole("note")).toBeNull();
});

test("an option at its default has a bare slider, with no value until one is typed", () => {
  show();
  const track = slider("Power precision");
  expect(track.getAttribute("aria-valuetext")).toBe("Not set");
  fireEvent.change(input("Power precision"), { target: { value: "2" } });
  expect(slider("Power precision").getAttribute("aria-valuenow")).toBe("2");
});

test("a click on a bare slider sets the value at its point, and the thumb takes the focus", async () => {
  show();
  const track = slider("Power precision");
  // jsdom lays nothing out: the track is 300 pixels wide from the window's left edge.
  track.getBoundingClientRect = () => new DOMRect(0, 0, 300, 16);
  fireEvent.pointerDown(track, { clientX: 190, pointerId: 1 });
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_options",
      args: { options: { power_precision: 2 } },
    },
  ]);
  const thumb = slider("Power precision");
  expect(thumb.getAttribute("aria-valuenow")).toBe("2");
  expect(thumb.getAttribute("aria-valuetext")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(thumb));
});

test("an arrow key on a bare slider sets the range's start, and the thumb takes the focus", async () => {
  show();
  const track = slider("Power precision");
  track.focus();
  fireEvent.keyDown(track, { key: "ArrowRight" });
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_options",
      args: { options: { power_precision: 0 } },
    },
  ]);
  const thumb = slider("Power precision");
  expect(thumb.getAttribute("aria-valuenow")).toBe("0");
  expect(thumb.getAttribute("aria-valuetext")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(thumb));
});

test("End on a bare slider sets the range's end", () => {
  show();
  fireEvent.keyDown(slider("Power precision"), { key: "End" });
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_options",
      args: { options: { power_precision: 3 } },
    },
  ]);
});

test("a bare slider waits while its option saves", async () => {
  show();
  fireEvent.change(input("Power precision"), { target: { value: "2" } });
  fireEvent.keyDown(input("Power precision"), { key: "Enter" });
  await act(async () => host.calls[0]!.resolve({ restart_required: false }));
  fireEvent.change(input("Power precision"), { target: { value: "" } });
  fireEvent.keyDown(input("Power precision"), { key: "Enter" });
  const track = slider("Power precision");
  expect(track.getAttribute("aria-disabled")).toBe("true");
  expect(track.getAttribute("aria-valuetext")).toBe("Not set");
  fireEvent.keyDown(track, { key: "ArrowRight" });
  fireEvent.pointerDown(track, { clientX: 0, pointerId: 1 });
  expect(sent().map(({ args }) => args)).toEqual([
    { options: { power_precision: 2 } },
    { options: { power_precision: null } },
  ]);
});

test("an option saves through set_options, shows at once, and says that it saved", async () => {
  show();
  fireEvent.change(input("Power calibration"), { target: { value: "-5" } });
  fireEvent.keyDown(input("Power calibration"), { key: "Enter" });
  fireEvent.click(radio("Effect color mode", "Update"));

  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_options",
      args: { options: { power_calibration: -5 } },
    },
    {
      op: "zigbee.device.set_options",
      args: { options: { effect_color_mode: "update" } },
    },
  ]);
  expect(input("Power calibration").value).toBe("-5");
  expect(checked("Effect color mode", "Update")).toBe(true);
  const note = within(
    screen.getByRole("group", { name: "Effect color mode" }),
  ).getByRole("status");
  expect(note.textContent).toBe("Saving…");
  await act(async () => host.calls[1]!.resolve({ restart_required: false }));
  expect(note.textContent).toBe("Saved");
});

test("an option's failed save puts its value back and says why", async () => {
  show();
  fireEvent.change(input("Power calibration"), { target: { value: "10" } });
  fireEvent.blur(input("Power calibration"));
  await act(async () =>
    host.calls[0]!.reject("Zigbee2MQTT did not answer device/options"),
  );
  expect(input("Power calibration").value).toBe("2.5");
  const field = screen.getByRole("group", { name: "Power calibration" });
  expect(within(field).getByRole("status").textContent).toBe("Not saved");
  expect(within(field).getByRole("alert").textContent).toBe(
    "Zigbee2MQTT did not answer device/options",
  );
});

test("an emptied option, or Default, puts back Zigbee2MQTT's default", () => {
  show({
    ...OPTIONS,
    options: [value(CALIBRATION, 2.5), value(STATE_ACTION, true)],
  });
  fireEvent.change(input("Power calibration"), { target: { value: "" } });
  expect(input("Power calibration").getAttribute("aria-invalid")).toBeNull();
  fireEvent.keyDown(input("Power calibration"), { key: "Enter" });
  fireEvent.click(radio("State action", "Default"));
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_options",
      args: { options: { power_calibration: null } },
    },
    {
      op: "zigbee.device.set_options",
      args: { options: { state_action: null } },
    },
  ]);
  expect(input("Power calibration").placeholder).toBe("Default");
  expect(checked("State action", "Default")).toBe(true);
});

test("an option out of its range is refused before it is sent", () => {
  show();
  fireEvent.change(input("Power precision"), { target: { value: "4" } });
  fireEvent.keyDown(input("Power precision"), { key: "Enter" });
  expect(
    within(screen.getByRole("group", { name: "Power precision" })).getByRole(
      "alert",
    ).textContent,
  ).toBe("Out of range: From 0 to 3");
  expect(sent()).toEqual([]);
});

test("while Zigbee2MQTT waits for a restart, the section links to the restart, and no option says it waits", async () => {
  show();
  fireEvent.click(radio("State action", "On"));
  // Zigbee2MQTT's flag is one for every change: an earlier one waits for the restart.
  await act(async () => host.calls[0]!.resolve({ restart_required: true }));
  act(() =>
    host.setValue(DEVICE, {
      ...OPTIONS,
      options: [
        value(CALIBRATION, 2.5),
        value(PRECISION),
        value(STATE_ACTION, true),
        value(EFFECT_MODE, "stop"),
      ],
      restart_required: true,
    }),
  );
  const notice = within(options()).getByRole("note", {
    name: "Zigbee2MQTT needs a restart",
  });
  fireEvent.click(
    within(notice).getByRole("button", { name: "To the restart" }),
  );
  expect(pagesOpened).toEqual([{ page: "pairing", path: ["restart"] }]);
  const field = screen.getByRole("group", { name: "State action" });
  expect(within(field).getByRole("status").textContent).toBe("Saved");
  expect(within(field).queryByText(/restart/)).toBeNull();

  // Zigbee2MQTT restarted: the note goes.
  act(() => host.setValue(DEVICE, { ...OPTIONS, restart_required: false }));
  expect(within(options()).queryByRole("note")).toBeNull();
});

test("an emptied text, an empty composite and an empty list put back Zigbee2MQTT's default", () => {
  show({
    ...OPTIONS,
    options: [
      value(TOPIC, "kitchen/plug"),
      value(BRIGHTNESS, { delta: 20, interval: 200 }),
      value(NO_OCCUPANCY, [10]),
    ],
  });
  const topic = input("Custom topic");
  fireEvent.change(topic, { target: { value: "" } });
  fireEvent.keyDown(topic, { key: "Enter" });

  const brightness = screen.getByRole("group", {
    name: "Simulated brightness",
  });
  for (const part of ["Delta", "Interval"]) {
    const box = within(brightness).getByRole("textbox", { name: part });
    fireEvent.change(box, { target: { value: "" } });
  }
  fireEvent.click(within(brightness).getByRole("button", { name: "Save" }));

  const since = screen.getByRole("group", { name: "No occupancy since" });
  fireEvent.click(within(since).getByRole("button", { name: "Remove Item 1" }));
  fireEvent.click(within(since).getByRole("button", { name: "Save" }));

  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_options",
      args: { options: { custom_topic: null } },
    },
    {
      op: "zigbee.device.set_options",
      args: { options: { simulated_brightness: null } },
    },
    {
      op: "zigbee.device.set_options",
      args: { options: { no_occupancy_since: null } },
    },
  ]);
});

test("a guest sees the options as values, one not set as the default, without how to set them", () => {
  show({ ...OPTIONS, restart_required: true }, { role: "guest" });
  expect(
    within(options()).getByText("How Zigbee2MQTT handles this device."),
  ).toBeTruthy();
  expect(within(options()).queryByRole("note")).toBeNull();
  expect(within(options()).queryByRole("textbox")).toBeNull();
  expect(within(options()).getByRole("list").textContent).toBe(
    "Power calibration2.5 %Power precisionDefaultState actionDefaultEffect color modeStop",
  );
});

test("an unavailable device's options take no change, and say why", () => {
  show(OPTIONS, {
    extra: { state: { value: { ...OPTIONS }, status: "offline", at: 0 } },
  });
  // The options are the only fields: the reason is said with them.
  expect(
    within(options()).getByText(
      "Unavailable: its settings change once it is back.",
    ),
  ).toBeTruthy();
  expect(input("Power calibration").disabled).toBe(true);
  expect(radio("State action", "On")).toHaveProperty("disabled", true);
});
