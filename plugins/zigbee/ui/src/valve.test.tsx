import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { DropIcon, DropSlashIcon, PipeIcon } from "@phosphor-icons/react";
import { signalTone, stateOf, type CardSizes, type Entity } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import ZigbeeUi from "./index";
import type { DeviceState, SensorState, ValveState } from "./types.gen";

const IEEE = "0x00158d0001000008";
const VALVE = `zigbee.${IEEE}-valve`;
const SENSOR = `zigbee.${IEEE}-sensor`;
const NOW_S = Date.now() / 1000;

// A garden valve that opens part way: open at 40%.
const GARDEN: ValveState = {
  open: true,
  position: 40,
  features: { position: true, dry: false },
};
// A mains valve that says whether water reaches it, open and dry.
const MAINS: ValveState = {
  open: true,
  dry: true,
  features: { position: false, dry: true },
};
// A valve with the fewest fields: it has not said whether it is open.
const BARE: ValveState = { features: { position: false, dry: false } };

// The valve's device also detects a leak and measures the flow.
const LEAKING: SensorState = {
  water_leak: true,
  flow: 1.5,
  fields: ["water_leak", "flow"],
  measured: ["flow"],
};

const DEVICE: DeviceState = {
  battery: 91,
  link_quality: 120,
  last_seen: NOW_S - 120,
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
const sent = () =>
  host.calls.map(({ op, args, confirmed }) => ({ op, args, confirmed }));

const show = (
  value: ValveState,
  size: keyof CardSizes | "detail" = "detail",
  more: {
    device?: DeviceState | null;
    sensor?: SensorState;
    extra?: Partial<Entity>;
  } = {},
) => {
  const device = more.device === undefined ? DEVICE : more.device;
  host = fakeHost([
    entity(
      VALVE,
      "zigbee.valve",
      { ...value },
      { name: "Garden valve", ...more.extra },
    ),
    ...(device === null
      ? []
      : [entity(`zigbee.${IEEE}`, "zigbee.device", { ...device })]),
    ...(more.sensor === undefined
      ? []
      : [entity(SENSOR, "zigbee.sensor", { ...more.sensor })]),
  ]);
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={VALVE} />
    ) : (
      <Card ui={ZigbeeUi} id={VALVE} size={size} />
    ),
  );
};
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const valveUi = ZigbeeUi.entities["zigbee.valve"];

test("a valve shows whether it is open, then its position and its water as the card grows", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show(GARDEN, size, { sensor: LEAKING });
    const found = {
      open: !!screen.queryByText("Open", { selector: "p" }),
      close: button("Close").textContent,
      slider: !!screen.queryByRole("slider", { name: "Position" }),
      marks: !!screen.queryByRole("list", { name: "Water" }),
      facts: !!screen.queryByRole("list", { name: "Device" }),
    };
    view.unmount();
    return found;
  });
  expect(seen).toEqual([
    { open: true, close: "", slider: false, marks: false, facts: false },
    { open: true, close: "", slider: false, marks: false, facts: false },
    { open: true, close: "Close", slider: true, marks: true, facts: true },
  ]);
  expect(valveUi.sizes).toEqual({
    min: [2, 2],
    default: [3, 2],
    max: [4, 3],
  });
});

test("a short card names a leak first, then no water, then how far it is open", () => {
  const line = (value: ValveState, sensor?: SensorState) => {
    const view = show(value, "default", { sensor });
    const found = ["Leak detected", "No water", "40% open"].find(
      (text) => screen.queryByText(text) !== null,
    );
    const className = found ? screen.getByText(found).className : "";
    view.unmount();
    return [found, className.match(/text-(destructive|warning)/)?.[1]];
  };
  expect(line({ ...MAINS, features: GARDEN.features }, LEAKING)).toEqual([
    "Leak detected",
    "destructive",
  ]);
  expect(line(MAINS)).toEqual(["No water", "warning"]);
  expect(line(GARDEN)).toEqual(["40% open", undefined]);
});

test("a tall card marks a leak, no water and the flow", () => {
  show(MAINS, "max", { sensor: LEAKING });
  const marks = within(screen.getByRole("list", { name: "Water" }));
  expect(marks.getAllByRole("listitem").map((m) => m.textContent)).toEqual([
    "Leak detected",
    "No water",
    "Flow 1.5",
  ]);
});

test("close shows the valve closed at once, waits, and goes back when refused", async () => {
  show(GARDEN, "min");
  fireEvent.click(button("Close"));
  expect(sent()).toEqual([
    { op: "zigbee.valve.set", args: { open: false }, confirmed: false },
  ]);
  expect(screen.getByText("Closed")).toBeTruthy();
  expect(screen.getByRole("status", { name: "Sending" })).toBeTruthy();
  act(() => host.calls[0]!.reject("Garden valve did not answer"));
  await waitFor(() => expect(screen.getByText("Open")).toBeTruthy());
  expect(host.notices).toEqual(["Error: Garden valve did not answer"]);
  expect(screen.queryByRole("status", { name: "Sending" })).toBeNull();
});

test("open goes at once while no leak is reported", () => {
  show({ ...GARDEN, open: false }, "default");
  fireEvent.click(button("Open"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(sent()).toEqual([
    { op: "zigbee.valve.set", args: { open: true }, confirmed: false },
  ]);
});

test("open asks first while a leak is reported, and shows it open once confirmed", async () => {
  show({ ...GARDEN, open: false }, "default", { sensor: LEAKING });
  fireEvent.click(button("Open"));
  const dialog = screen.getByRole("alertdialog", {
    name: "Open Garden valve?",
  });
  expect(sent()).toEqual([]);
  fireEvent.click(within(dialog).getByRole("button", { name: "Open" }));
  await waitFor(() => expect(host.calls).toHaveLength(1));
  expect(sent()).toEqual([
    { op: "zigbee.valve.set", args: { open: true }, confirmed: true },
  ]);
  expect(screen.getByText("Open", { selector: "p" })).toBeTruthy();
  expect(screen.queryByText("Closed")).toBeNull();
});

test("a position that opens a closed valve asks first while a leak is reported", async () => {
  show({ ...GARDEN, open: false, position: 0 }, "max", { sensor: LEAKING });
  fireEvent.keyDown(screen.getByRole("slider", { name: "Position" }), {
    key: "ArrowRight",
  });
  const dialog = screen.getByRole("alertdialog", {
    name: "Open Garden valve?",
  });
  expect(sent()).toEqual([]);
  fireEvent.click(within(dialog).getByRole("button", { name: "Open" }));
  await waitFor(() => expect(host.calls).toHaveLength(1));
  expect(sent()).toEqual([
    { op: "zigbee.valve.set", args: { position: 1 }, confirmed: true },
  ]);
  expect(screen.getByText("Open", { selector: "p" })).toBeTruthy();
});

test("a refused position goes back to the one the valve is at", async () => {
  show(GARDEN, "max");
  fireEvent.keyDown(screen.getByRole("slider", { name: "Position" }), {
    key: "ArrowRight",
  });
  const position = () => stateOf<ValveState>(host.entity(VALVE))?.position;
  expect(position()).toBe(41);
  act(() => host.calls[0]!.reject());
  await waitFor(() => expect(position()).toBe(40));
});

test("the position slider sets how far it opens, at once", () => {
  show(GARDEN, "max");
  fireEvent.keyDown(screen.getByRole("slider", { name: "Position" }), {
    key: "ArrowRight",
  });
  expect(sent()).toEqual([
    { op: "zigbee.valve.set", args: { position: 41 }, confirmed: false },
  ]);
  expect(screen.getAllByText("41%").length).toBeGreaterThan(0);
});

test("a valve without a position has no slider", () => {
  show(MAINS, "max");
  expect(screen.queryByRole("slider")).toBeNull();
});

test("the detail has both buttons, the position, the water and the device's facts", () => {
  show(MAINS, "detail", { sensor: LEAKING });
  expect(button("Open").dataset.variant).toBe("outline");
  expect(button("Close").dataset.variant).toBe("default");
  const water = within(screen.getByRole("list", { name: "Water" }));
  expect(water.getAllByRole("listitem").map((t) => t.textContent)).toEqual([
    "Water supplyNo water",
    "LeakDetected",
    "Flow1.5",
  ]);
  const facts = within(screen.getByRole("list", { name: "Device" }));
  expect(facts.getByText("91%")).toBeTruthy();
});

test("a valve with the fewest fields shows it has not said, with its button and nothing more", () => {
  show(BARE, "max", { device: null });
  expect(screen.getByText("Not reported yet")).toBeTruthy();
  expect(button("Open")).toBeTruthy();
  expect(screen.queryByRole("slider")).toBeNull();
  expect(screen.queryByRole("list")).toBeNull();
});

test("its icon follows the water: through, shut, or not said", () => {
  const icon = (value: ValveState) => {
    const view = show(value, "min");
    const found = valveUi.icon(host.entity(VALVE));
    view.unmount();
    return found;
  };
  expect(icon(GARDEN)).toBe(DropIcon);
  expect(icon({ ...GARDEN, open: false })).toBe(DropSlashIcon);
  expect(icon(BARE)).toBe(PipeIcon);
});

test("a low battery marks a small card", () => {
  show(GARDEN, "min", { device: { ...DEVICE, battery: 12 } });
  expect(screen.getByRole("img", { name: "Battery low: 12%" })).toBeTruthy();
});

test("an unavailable valve says when it was last seen, and its controls wait", () => {
  show(GARDEN, "max", {
    extra: { state: { value: { ...GARDEN }, status: "offline", at: 0 } },
  });
  expect(
    screen.getAllByText("Unavailable, last seen 2 minutes ago").length,
  ).toBeGreaterThan(0);
  expect(button("Close").disabled).toBe(true);
  expect(
    screen
      .getByRole("slider", { name: "Position" })
      .hasAttribute("data-disabled"),
  ).toBe(true);
});

test("a valve reads in Greek", () => {
  show(MAINS, "default");
  act(() => host.setLocale("el"));
  expect(screen.getByText("Ανοιχτή")).toBeTruthy();
  expect(screen.getByText("Χωρίς νερό")).toBeTruthy();
});

test("a valve whose supply is dry warns; one with water, or not knowing, does not", () => {
  const tone = ZigbeeUi.entities["zigbee.valve"].tone!;
  const valve = (value: ValveState) =>
    entity(VALVE, "zigbee.valve", { ...value });
  expect(tone(valve(MAINS))).toEqual(signalTone("warning", 0.6));
  expect(tone(valve({ ...MAINS, dry: false }))).toBeNull();
  expect(tone(valve(GARDEN))).toBeNull();
  expect(tone(valve(BARE))).toBeNull();
});
