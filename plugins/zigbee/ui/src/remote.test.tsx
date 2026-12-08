import { act, render, screen, within } from "@testing-library/react";
import type { CardSizes, Entity } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import ZigbeeUi from "./index";
import type { DeviceState, RemoteState } from "./types.gen";

const IEEE = "0x001788010c4d2e93";
const REMOTE = `zigbee.${IEEE}-remote`;
const NOW_S = Date.now() / 1000;
const ACTIONS = [
  "on_press",
  "on_press_release",
  "up_hold",
  "up_hold_release",
  "off_press",
];
// A dimmer remote pressed a minute ago.
const DIMMER: RemoteState = {
  battery: 82,
  actions: ACTIONS,
  last: { action: "up_hold_release", endpoint: null, at: NOW_S - 60 },
};
// A button with no battery reading, not pressed since the connection started.
const BUTTON: RemoteState = { actions: [] };

const DEVICE: DeviceState = {
  battery: 82,
  link_quality: 156,
  last_seen: NOW_S - 60,
  writable: [],
  info: {
    ieee_address: IEEE,
    device_type: "EndDevice",
    interview_state: "SUCCESSFUL",
    supported: true,
    supports_ota: false,
  },
  config: [],
  values: [],
  options: [],
  restart_required: false,
  endpoints: [],
};

let host: ReturnType<typeof fakeHost>;

const show = (
  value: RemoteState,
  size: keyof CardSizes | "detail",
  more: {
    device?: DeviceState | null;
    extra?: Partial<Entity>;
  } = {},
) => {
  const device = more.device === undefined ? DEVICE : more.device;
  host = fakeHost([
    entity(
      REMOTE,
      "zigbee.remote",
      { ...value },
      { name: "Bedside", ...more.extra },
    ),
    ...(device === null
      ? []
      : [entity(`zigbee.${IEEE}`, "zigbee.device", { ...device })]),
  ]);
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={REMOTE} />
    ) : (
      <Card ui={ZigbeeUi} id={REMOTE} size={size} />
    ),
  );
};

test("a remote shows its last press and when it came", () => {
  show(DIMMER, "min");
  expect(screen.getByText("Up hold released")).toBeTruthy();
  expect(screen.getByText("1 minute ago")).toBeTruthy();
});

test("a new press takes the place of the last", () => {
  show(DIMMER, "min");
  act(() =>
    host.setValue(REMOTE, {
      ...DIMMER,
      last: { action: "off_press", endpoint: null, at: Date.now() / 1000 },
    }),
  );
  expect(screen.getByText("Off press")).toBeTruthy();
  expect(screen.getByText("just now")).toBeTruthy();
});

test("a remote not pressed yet says so", () => {
  show(BUTTON, "max");
  expect(screen.getByText("No press yet")).toBeTruthy();
  expect(screen.queryByText(/Battery/)).toBeNull();
});

test("the battery shows from three cells wide", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show(DIMMER, size);
    const found = !!screen.queryByText("1 minute ago · Battery 82%");
    view.unmount();
    return found;
  });
  expect(seen).toEqual([false, true, true]);
  expect(ZigbeeUi.entities["zigbee.remote"].sizes).toEqual({
    min: [2, 2],
    default: [3, 2],
    max: [4, 2],
  });
});

test("the detail lists what it sends, by name and by Zigbee2MQTT's word, the last marked", () => {
  show(DIMMER, "detail");
  const list = screen.getByRole("list", { name: "What it sends" });
  const rows = within(list).getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual([
    "On presson_press",
    "On releaseon_press_release",
    "Up holdup_hold",
    "Up hold releasedup_hold_releaseLast",
    "Off pressoff_press",
  ]);
  expect(screen.getByText("82%")).toBeTruthy();
});

test("a button that sends nothing it names has no list", () => {
  show(BUTTON, "detail");
  expect(screen.queryByRole("list", { name: "What it sends" })).toBeNull();
  expect(screen.getByRole("list", { name: "Device" })).toBeTruthy();
});

test("a low battery is a mark on a wide card, not a second line", () => {
  show({ ...DIMMER, battery: 12 }, "max", {
    device: { ...DEVICE, battery: 12 },
  });
  expect(screen.getByRole("img", { name: "Battery low: 12%" })).toBeTruthy();
  expect(screen.getByText("1 minute ago")).toBeTruthy();
  expect(screen.queryByText(/Battery 12%/)).toBeNull();
});

test("an unavailable remote keeps its last press and says since when it was last seen", () => {
  show(DIMMER, "default", {
    extra: { state: { value: { ...DIMMER }, status: "offline", at: 0 } },
  });
  expect(screen.getByText("Up hold released")).toBeTruthy();
  expect(
    screen.getByText("Unavailable, last seen 1 minute ago · Battery 82%"),
  ).toBeTruthy();
});

test("a remote whose device is not in Shelter shows its press, and no facts", () => {
  show(DIMMER, "detail", { device: null });
  expect(screen.getAllByText("Up hold released")).toHaveLength(2);
  expect(screen.queryByRole("list", { name: "Device" })).toBeNull();
  expect(screen.getByRole("list", { name: "What it sends" })).toBeTruthy();
});

const NAMED = [
  "single",
  "double_left",
  "on_press_release",
  "down_hold",
  "brightness_move_up",
  "rotate_right",
  "scene_3",
];

test("an action reads as a phrase; a side or a word the catalog lacks reads as it can", () => {
  show({ actions: NAMED }, "detail");
  expect(NAMED.map((action) => screen.getAllByText(action).length > 0)).toEqual(
    NAMED.map(() => true),
  );
  for (const name of [
    "Single press",
    "Double press, left",
    "On release",
    "Down hold",
    "Brighten, held",
    "Rotate right",
    "Scene 3",
  ])
    expect(screen.getByText(name)).toBeTruthy();
});

test("an action reads in Greek as a whole phrase", () => {
  show({ actions: NAMED }, "detail");
  act(() => host.setLocale("el"));
  for (const name of [
    "Μονό πάτημα",
    "Διπλό πάτημα, αριστερά",
    "Άφημα (άναμμα)",
    "Κράτημα (κάτω)",
    "Δυνάμωμα, με κράτημα",
    "Περιστροφή δεξιά",
    "Σκηνή 3",
  ])
    expect(screen.getByText(name)).toBeTruthy();
});

test("the last press reads in Greek", () => {
  show(DIMMER, "min");
  act(() => host.setLocale("el"));
  expect(screen.getByText("Άφημα μετά από κράτημα (πάνω)")).toBeTruthy();
});
