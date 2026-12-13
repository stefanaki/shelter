import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { ResponsiveDialog, type Entity } from "@shelter/sdk";
import {
  Detail,
  entity,
  fakeHost,
  isPlace,
  isVisuallyHidden,
} from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import { DEVICE, FULL } from "./device.fixtures";
import ZigbeeUi from "./index";
import type { DeviceState, DeviceValue, Expose } from "./types.gen";

const value = (expose: Expose, value?: unknown): DeviceValue => ({
  expose,
  value,
});

// As Zigbee2MQTT's lock exposes it (`e.pincode()`).
const PIN_CODE: Expose = {
  type: "composite",
  name: "pin_code",
  label: "Pin code",
  property: "pin_code",
  access: 7,
  features: [
    {
      type: "numeric",
      name: "user",
      label: "User",
      property: "user",
      access: 2,
      description: "User ID to set or clear the pincode for",
    },
    {
      type: "enum",
      name: "user_type",
      label: "User type",
      property: "user_type",
      access: 2,
      values: [
        "unrestricted",
        "year_day_schedule",
        "week_day_schedule",
        "master",
        "non_access",
      ],
    },
    {
      type: "binary",
      name: "user_enabled",
      label: "User enabled",
      property: "user_enabled",
      access: 2,
      value_on: true,
      value_off: false,
    },
    {
      type: "numeric",
      name: "pin_code",
      label: "PIN code",
      property: "pin_code",
      access: 2,
      description: "Pincode to set, set pincode to null to clear",
    },
  ],
};
const LEVELS: Expose = {
  type: "list",
  name: "levels",
  label: "Levels",
  property: "levels",
  access: 7,
  item_type: {
    type: "numeric",
    name: "level",
    access: 7,
    unit: "%",
    value_min: 0,
    value_max: 10,
  },
  length_min: 1,
  length_max: 3,
};
const SCHEDULE: Expose = {
  type: "list",
  name: "schedule",
  label: "Schedule",
  property: "schedule",
  access: 2,
  item_type: {
    type: "composite",
    name: "transition",
    access: 2,
    features: [
      {
        type: "text",
        name: "time",
        label: "Time",
        property: "time",
        access: 2,
      },
      {
        type: "numeric",
        name: "temperature",
        label: "Temperature",
        property: "temperature",
        access: 2,
        unit: "°C",
        value_min: 5,
        value_max: 30,
        value_step: 0.5,
      },
    ],
  },
  length_max: 6,
};
const NIGHT: Expose = {
  type: "binary",
  name: "led_disabled_night",
  label: "Led disabled night",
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

const STATE: DeviceState = {
  ...FULL,
  writable: [
    "keypad_lockout",
    "led_disabled_night",
    "levels",
    "pin_code",
    "schedule",
  ],
  config: [value(NIGHT, false), value(LOCKOUT, "unlock")],
  values: [
    value(PIN_CODE, null),
    value(LEVELS, [2, 4]),
    value(SCHEDULE, [{ time: "06:30", temperature: 21 }]),
  ],
};

let host: ReturnType<typeof fakeHost>;
const sent = () => host.calls.map(({ op, args }) => ({ op, args }));

const show = (
  state: DeviceState = STATE,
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
        { name: "Door", ...more.extra },
      ),
    ],
    { role: more.role ?? "owner" },
  );
  render(
    <ResponsiveDialog open onOpenChange={() => undefined} title="Door">
      <Detail ui={ZigbeeUi} id={DEVICE} at={more.at} />
    </ResponsiveDialog>,
  );
};
const group = (name: string) => screen.getByRole("group", { name });
const textbox = (scope: HTMLElement, name: string) =>
  within(scope).getByRole("textbox", { name }) as HTMLInputElement;
const button = (scope: HTMLElement, name: string) =>
  within(scope).getByRole("button", { name }) as HTMLButtonElement;
const pin = () =>
  within(group("Pin code")).getByLabelText<HTMLInputElement>("PIN code");

/** The checked chip's text in a group of choices. */
function picked(container: HTMLElement, name: string): string | null {
  return within(within(container).getByRole("radiogroup", { name })).getByRole(
    "radio",
    { checked: true },
  ).textContent;
}

test("a composite is a group of its parts under its heading, saved as a whole", async () => {
  show();
  const codes = group("Pin code");
  expect(within(codes).getByRole("heading", { name: "Pin code" })).toBeTruthy();
  expect(codes.textContent).toContain("An empty field clears that part.");
  expect(button(codes, "Raise User")).toBeTruthy();
  expect(picked(codes, "User type")).toBe("Not set");
  const enabled = within(codes).getByRole("radiogroup", {
    name: "User enabled",
  });
  expect(
    within(enabled)
      .getByRole("radio", { name: "Not set" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  // Unchanged, it has nothing to save.
  expect(within(codes).queryByRole("button", { name: "Save" })).toBeNull();

  fireEvent.change(textbox(codes, "User"), { target: { value: "3" } });
  fireEvent.click(within(enabled).getByRole("radio", { name: "On" }));
  fireEvent.change(pin(), { target: { value: "4821" } });
  expect(sent()).toEqual([]);
  fireEvent.click(button(codes, "Save"));
  // An empty part sends null: it clears that part.
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_value",
      args: {
        property: "pin_code",
        value: {
          user: 3,
          user_type: null,
          user_enabled: true,
          pin_code: 4821,
        },
      },
    },
  ]);
  expect(within(codes).getByRole("status").textContent).toBe("Saving…");
  expect(textbox(codes, "User").value).toBe("3");
  expect(within(codes).queryByRole("button", { name: "Save" })).toBeNull();
  // The heading keeps the focus once Save goes.
  expect(document.activeElement).toBe(
    within(codes).getByRole("heading", { name: "Pin code" }),
  );
  await act(async () => host.calls[0]!.resolve(null));
  expect(within(codes).getByRole("status").textContent).toBe("Saved");
});

test("opened at a composite, the detail shows its group; its parts are never a place", () => {
  show(STATE, { at: "pin_code" });
  const codes = group("Pin code");
  expect(document.activeElement).toBe(codes);
  expect(isPlace(codes)).toBe(true);
  const parts = within(codes).getAllByRole("group");
  expect(parts.length).toBeGreaterThan(0);
  for (const part of parts) expect(isPlace(part)).toBe(false);
});

test("a composite's and a list's fields take no change while their save runs", async () => {
  show();
  const codes = group("Pin code");
  fireEvent.change(textbox(codes, "User"), { target: { value: "3" } });
  fireEvent.keyDown(textbox(codes, "User"), { key: "Enter" });
  expect(textbox(codes, "User").disabled).toBe(true);
  expect(pin().disabled).toBe(true);
  // Enter saved from a field that is now off: the heading keeps the focus in the group.
  expect(document.activeElement).toBe(
    within(codes).getByRole("heading", { name: "Pin code" }),
  );
  await act(async () => host.calls[0]!.reject("no answer"));
  expect(textbox(codes, "User").disabled).toBe(false);

  const levels = group("Levels");
  fireEvent.change(textbox(levels, "Item 1"), { target: { value: "3" } });
  fireEvent.click(button(levels, "Save"));
  expect(textbox(levels, "Item 1").disabled).toBe(true);
  expect(button(levels, "Add item").disabled).toBe(true);
  expect(button(levels, "Remove Item 1").disabled).toBe(true);
  expect(levels.contains(document.activeElement)).toBe(true);
  await act(async () => host.calls[1]!.resolve(null));
  expect(textbox(levels, "Item 1").disabled).toBe(false);
});

test("a field names in aria-describedby only the lines it shows", () => {
  show();
  const levels = group("Levels");
  fireEvent.change(textbox(levels, "Item 2"), { target: { value: "11" } });
  // A list's item has no line of its own, unless it is wrong.
  expect(textbox(levels, "Item 1").hasAttribute("aria-describedby")).toBe(
    false,
  );
  expect(textbox(levels, "Item 2").hasAttribute("aria-describedby")).toBe(true);
  const dialog = screen.getByRole("dialog", { name: "Door" });
  const named = [...dialog.querySelectorAll("[aria-describedby]")].flatMap(
    (element) => element.getAttribute("aria-describedby")!.split(" "),
  );
  expect(named.length).toBeGreaterThan(0);
  for (const id of named)
    expect(document.getElementById(id), id).not.toBeNull();
});

test("a PIN is masked until shown, and takes digits that do not start with 0", () => {
  show();
  const codes = group("Pin code");
  const show_ = button(codes, "Show PIN code");
  expect(pin().type).toBe("password");
  expect(show_.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(show_);
  expect(pin().type).toBe("text");
  expect(show_.getAttribute("aria-pressed")).toBe("true");

  for (const typed of ["0482", "48.5", "48a"]) {
    fireEvent.change(pin(), { target: { value: typed } });
    expect(within(codes).getByRole("alert").textContent).toBe(
      "Digits only, not starting with 0",
    );
    expect(pin().getAttribute("aria-invalid")).toBe("true");
    expect(button(codes, "Save").disabled).toBe(true);
  }
  fireEvent.change(pin(), { target: { value: "4821" } });
  expect(within(codes).queryByRole("alert")).toBeNull();
  fireEvent.keyDown(pin(), { key: "Enter" });
  expect(sent()).toHaveLength(1);
});

test("Escape and Cancel put a composite's stored value back; the detail stays", () => {
  show({
    ...STATE,
    values: [
      value(PIN_CODE, {
        user: 1,
        user_type: "master",
        user_enabled: true,
        pin_code: null,
      }),
    ],
  });
  const codes = group("Pin code");
  expect(textbox(codes, "User").value).toBe("1");
  expect(picked(codes, "User type")).toBe("Master");
  fireEvent.change(textbox(codes, "User"), { target: { value: "2" } });
  fireEvent.keyDown(textbox(codes, "User"), { key: "Escape" });
  expect(textbox(codes, "User").value).toBe("1");
  expect(screen.getByRole("dialog", { name: "Door" })).toBeTruthy();
  fireEvent.change(textbox(codes, "User"), { target: { value: "" } });
  fireEvent.click(button(codes, "Cancel"));
  expect(textbox(codes, "User").value).toBe("1");
  expect(sent()).toEqual([]);
});

test("Escape leaves the focus in a field that stays, and puts it on the heading when its row goes", () => {
  show();
  const levels = group("Levels");
  fireEvent.change(textbox(levels, "Item 1"), { target: { value: "3" } });
  textbox(levels, "Item 1").focus();
  fireEvent.keyDown(textbox(levels, "Item 1"), { key: "Escape" });
  expect(textbox(levels, "Item 1").value).toBe("2");
  expect(document.activeElement).toBe(textbox(levels, "Item 1"));

  fireEvent.click(button(levels, "Add item"));
  expect(document.activeElement).toBe(textbox(levels, "Item 3"));
  fireEvent.keyDown(textbox(levels, "Item 3"), { key: "Escape" });
  expect(within(levels).queryByRole("textbox", { name: "Item 3" })).toBeNull();
  expect(document.activeElement).toBe(
    within(levels).getByRole("heading", { name: "Levels" }),
  );

  fireEvent.change(textbox(levels, "Item 2"), { target: { value: "5" } });
  button(levels, "Save").focus();
  fireEvent.keyDown(button(levels, "Save"), { key: "Escape" });
  expect(within(levels).queryByRole("button", { name: "Save" })).toBeNull();
  expect(document.activeElement).toBe(
    within(levels).getByRole("heading", { name: "Levels" }),
  );
  expect(sent()).toEqual([]);
});

test("Escape leaves alone a focus outside the group", () => {
  show();
  const levels = group("Levels");
  fireEvent.change(textbox(levels, "Item 1"), { target: { value: "3" } });
  const night = screen.getByRole("switch", { name: "Led disabled night" });
  night.focus();
  fireEvent.keyDown(night, { key: "Escape" });
  expect(textbox(levels, "Item 1").value).toBe("2");
  expect(document.activeElement).toBe(night);
});

test("a composite's failed save puts its old value back and says why", async () => {
  show({
    ...STATE,
    values: [
      value(PIN_CODE, {
        user: 1,
        user_type: "master",
        user_enabled: true,
        pin_code: null,
      }),
    ],
  });
  const codes = group("Pin code");
  // An emptied part is cleared.
  fireEvent.change(textbox(codes, "User"), { target: { value: "" } });
  fireEvent.keyDown(textbox(codes, "User"), { key: "Enter" });
  expect(sent()[0]?.args).toEqual({
    property: "pin_code",
    value: {
      user: null,
      user_type: "master",
      user_enabled: true,
      pin_code: null,
    },
  });
  expect(textbox(codes, "User").value).toBe("");
  await act(async () => host.calls[0]!.reject("the lock refused the code"));
  expect(textbox(codes, "User").value).toBe("1");
  expect(within(codes).getByRole("status").textContent).toBe("Not saved");
  expect(within(codes).getByRole("alert").textContent).toBe(
    "the lock refused the code",
  );
});

test("a list's items are rows, each checked against its item type", () => {
  show();
  const levels = group("Levels");
  expect(levels.textContent).toContain("From 1 to 3 items");
  const rows = within(levels).getAllByRole("listitem");
  expect(rows).toHaveLength(2);
  expect(textbox(levels, "Item 1").value).toBe("2");
  expect(within(rows[0]!).getByText("%")).toBeTruthy();
  fireEvent.change(textbox(levels, "Item 2"), { target: { value: "11" } });
  expect(within(rows[1]!).getByRole("alert").textContent).toBe(
    "Out of range: From 0 to 10 %",
  );
  expect(button(levels, "Save").disabled).toBe(true);
  fireEvent.change(textbox(levels, "Item 2"), { target: { value: "" } });
  expect(within(rows[1]!).getByRole("alert").textContent).toBe("Enter a value");
  fireEvent.change(textbox(levels, "Item 2"), { target: { value: "7" } });
  fireEvent.click(button(levels, "Save"));
  expect(sent()).toEqual([
    {
      op: "zigbee.device.set_value",
      args: { property: "levels", value: [2, 7] },
    },
  ]);
});

test("a list adds up to its most items and removes down to its fewest", () => {
  show();
  const levels = group("Levels");
  const add = button(levels, "Add item");
  fireEvent.click(add);
  // The new row takes the focus, empty for its number.
  expect(document.activeElement).toBe(textbox(levels, "Item 3"));
  expect(textbox(levels, "Item 3").value).toBe("");
  expect(add.disabled).toBe(true);
  fireEvent.change(textbox(levels, "Item 3"), { target: { value: "9" } });
  fireEvent.click(button(levels, "Remove Item 1"));
  expect(
    within(levels)
      .getAllByRole("textbox")
      .map((input) => (input as HTMLInputElement).value),
  ).toEqual(["4", "9"]);
  // The row that took its place has the focus.
  expect(document.activeElement).toBe(button(levels, "Remove Item 1"));
  fireEvent.click(button(levels, "Remove Item 2"));
  expect(button(levels, "Remove Item 1").disabled).toBe(true);
  fireEvent.click(button(levels, "Save"));
  expect(sent()[0]?.args).toEqual({ property: "levels", value: [4] });
});

test("a list's items move up and down, and the moved row keeps the focus", () => {
  show();
  const levels = group("Levels");
  fireEvent.click(button(levels, "Move Item 2 up"));
  expect(
    within(levels)
      .getAllByRole("textbox")
      .map((input) => (input as HTMLInputElement).value),
  ).toEqual(["4", "2"]);
  // At the top, its other button keeps the focus.
  expect(document.activeElement).toBe(button(levels, "Move Item 1 down"));
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(
    within(levels)
      .getAllByRole("textbox")
      .map((input) => (input as HTMLInputElement).value),
  ).toEqual(["2", "4"]);
});

test("a list with too many items says so, and saves once it has few enough", async () => {
  show({ ...STATE, values: [value(LEVELS, [1, 2, 3, 4])] });
  const levels = group("Levels");
  expect(within(levels).getByRole("alert").textContent).toBe("At most 3 items");
  expect(button(levels, "Add item").disabled).toBe(true);
  fireEvent.click(button(levels, "Remove Item 4"));
  expect(within(levels).queryByRole("alert")).toBeNull();
  fireEvent.click(button(levels, "Save"));
  expect(sent()[0]?.args).toEqual({ property: "levels", value: [1, 2, 3] });
  await act(async () => host.calls[0]!.reject("no room"));
  // The old value is back, too many as it was.
  expect(within(levels).getAllByRole("listitem")).toHaveLength(4);
  expect(within(levels).getByText("no room")).toBeTruthy();
});

test("an empty list says so, and a list of composites adds a group of empty parts", () => {
  show({ ...STATE, values: [value(SCHEDULE, [])] });
  const schedule = group("Schedule");
  expect(schedule.textContent).toContain("No items yet.");
  expect(schedule.textContent).toContain("At most 6 items");
  fireEvent.click(button(schedule, "Add item"));
  const item = within(schedule).getByRole("group", { name: "Item 1" });
  expect(document.activeElement).toBe(textbox(item, "Time"));
  fireEvent.change(textbox(item, "Temperature"), { target: { value: "4" } });
  expect(within(item).getByRole("alert").textContent).toBe(
    "Out of range: From 5 to 30 °C · steps of 0.5",
  );
  fireEvent.change(textbox(item, "Time"), { target: { value: "07:00" } });
  fireEvent.change(textbox(item, "Temperature"), {
    target: { value: "20,5" },
  });
  fireEvent.click(button(schedule, "Save"));
  expect(sent()[0]?.args).toEqual({
    property: "schedule",
    value: [{ time: "07:00", temperature: 20.5 }],
  });
});

test("an empty part's slider has no value until one is typed", () => {
  show({ ...STATE, values: [value(SCHEDULE, [])] });
  const schedule = group("Schedule");
  fireEvent.click(button(schedule, "Add item"));
  const item = within(schedule).getByRole("group", { name: "Item 1" });
  expect(
    within(item)
      .getByRole("slider", { name: "Temperature" })
      .getAttribute("aria-valuetext"),
  ).toBe("Not set");
  fireEvent.change(textbox(item, "Temperature"), { target: { value: "21" } });
  expect(
    within(item)
      .getByRole("slider", { name: "Temperature" })
      .getAttribute("aria-valuenow"),
  ).toBe("21");
});

test("two saves of one list: the failed one goes back, the other stays", async () => {
  show();
  const night = screen.getByRole("switch", { name: "Led disabled night" });
  fireEvent.click(night);
  const lockout = screen.getByRole("radiogroup", { name: "Keypad lockout" });
  fireEvent.click(within(lockout).getByRole("radio", { name: "Lock" }));
  expect(sent()).toHaveLength(2);
  await act(async () => host.calls[0]!.reject("the device did not answer"));
  expect(night.getAttribute("aria-checked")).toBe("false");
  expect(
    within(lockout)
      .getByRole("radio", { name: "Lock" })
      .getAttribute("aria-checked"),
  ).toBe("true");
});

test("a saved value shows until the hub's state has it", async () => {
  show();
  const night = screen.getByRole("switch", { name: "Led disabled night" });
  fireEvent.click(night);
  await act(async () => host.calls[0]!.resolve(null));
  // A report from before the device took it.
  act(() => host.setValue(DEVICE, { ...STATE, config: [value(NIGHT, false)] }));
  expect(night.getAttribute("aria-checked")).toBe("true");
  // The hub's state has it: what the hub says next shows.
  act(() => host.setValue(DEVICE, { ...STATE, config: [value(NIGHT, true)] }));
  act(() => host.setValue(DEVICE, { ...STATE, config: [value(NIGHT, false)] }));
  expect(night.getAttribute("aria-checked")).toBe("false");
});

test("a guest sees a composite and a list as values, the PIN masked", () => {
  show(
    {
      ...STATE,
      values: [
        value(PIN_CODE, { user: 2, user_type: "master", pin_code: 4821 }),
        value(LEVELS, [2, 4]),
        value(SCHEDULE, [{ time: "06:30", temperature: 21 }]),
      ],
    },
    { role: "guest" },
  );
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(
    within(screen.getByRole("region", { name: "Controls" }))
      .getAllByRole("listitem")
      .map((row) => row.textContent),
  ).toEqual([
    "Pin codeUser: 2 · User type: Master · PIN code: ••••",
    "Levels2 %, 4 %",
    "ScheduleItems: 1",
  ]);
});

test("an unavailable device keeps a composite and a list, which take no change", () => {
  show(STATE, {
    extra: { state: { value: { ...STATE }, status: "offline", at: 0 } },
  });
  const codes = group("Pin code");
  expect(textbox(codes, "User").disabled).toBe(true);
  expect(pin().disabled).toBe(true);
  const levels = group("Levels");
  expect(button(levels, "Add item").disabled).toBe(true);
  expect(button(levels, "Remove Item 1").disabled).toBe(true);
  expect(textbox(levels, "Item 1").disabled).toBe(true);
});

test("a composite's switch or choice may be left empty, which clears that part", () => {
  show({
    ...STATE,
    values: [
      value(PIN_CODE, {
        user: 1,
        user_type: "master",
        user_enabled: true,
        pin_code: null,
      }),
    ],
  });
  const codes = group("Pin code");
  const enabled = within(codes).getByRole("radiogroup", {
    name: "User enabled",
  });
  expect(
    within(enabled)
      .getAllByRole("radio")
      .map((radio) => radio.textContent),
  ).toEqual(["Not set", "On", "Off"]);
  expect(
    within(enabled)
      .getByRole("radio", { name: "On" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  fireEvent.click(within(enabled).getByRole("radio", { name: "Not set" }));
  fireEvent.click(
    within(
      within(codes).getByRole("radiogroup", { name: "User type" }),
    ).getByRole("radio", { name: "Not set" }),
  );
  fireEvent.click(button(codes, "Save"));
  expect(sent()[0]?.args).toEqual({
    property: "pin_code",
    value: { user: 1, user_type: null, user_enabled: null, pin_code: null },
  });
});

test("a list of switches shows each item's switch, and a hex colour its swatch", () => {
  const FLAGS: Expose = {
    type: "list",
    name: "flags",
    label: "Flags",
    property: "flags",
    access: 7,
    item_type: {
      type: "binary",
      name: "flag",
      access: 7,
      value_on: "ON",
      value_off: "OFF",
    },
  };
  const GRADIENT: Expose = {
    type: "list",
    name: "gradient",
    label: "Gradient",
    property: "gradient",
    access: 7,
    item_type: { type: "text", name: "hex", access: 7 },
  };
  show({
    ...STATE,
    writable: ["flags", "gradient"],
    values: [value(FLAGS, ["ON", "OFF"]), value(GRADIENT, ["#ff6a00", "red"])],
  });
  const flags = group("Flags");
  const second = within(flags).getByRole("switch", { name: "Item 2" });
  expect(second.getAttribute("aria-checked")).toBe("false");
  expect(isVisuallyHidden(within(flags).getByText("Item 2"))).toBe(true);
  expect(isVisuallyHidden(second)).toBe(false);
  fireEvent.click(second);
  fireEvent.click(button(flags, "Save"));
  expect(sent()[0]?.args).toEqual({ property: "flags", value: ["ON", "ON"] });

  const rows = within(group("Gradient")).getAllByRole("listitem");
  expect(within(rows[0]!).queryByTestId("swatch")).not.toBeNull();
  expect(within(rows[1]!).queryByTestId("swatch")).toBeNull();
});
