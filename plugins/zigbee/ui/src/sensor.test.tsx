import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { BroadcastIcon, DoorOpenIcon } from "@phosphor-icons/react";
import type { CardSizes, Entity } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { expect, test } from "vitest";
import ZigbeeUi from "./index";
import { FIELDS } from "./fields";
import type { DeviceState, SensorState } from "./types.gen";

const IEEE = "0x00158d0001000001";
const SENSOR = `zigbee.${IEEE}-sensor`;
const DEVICE = `zigbee.${IEEE}`;
const SERIES = { kind: "series", unit: "°C", times: [], series: [] };
const NOW_S = Date.now() / 1000;

// Every field a sensor can have, with a value each: one door open, the alarms quiet.
const EVERY: SensorState = {
  ...Object.fromEntries(
    Object.entries(FIELDS).map(([id, field]) => [
      id,
      field.kind === "measure" ? 1 : field.kind === "words" ? "high" : false,
    ]),
  ),
  temperature: 20.44,
  humidity: 48.2,
  pressure: 1013.2,
  illuminance: 1200,
  co2: 612,
  hcho: 0.0214,
  power: 412.6,
  contact: false,
  fields: Object.keys(FIELDS),
  measured: ["temperature", "humidity"],
};
// A motion sensor that measures the room too.
const HALL: SensorState = {
  occupancy: true,
  temperature: 20.4,
  humidity: 48,
  pressure: 1013,
  illuminance: 120,
  tamper: false,
  fields: [
    "temperature",
    "humidity",
    "pressure",
    "occupancy",
    "illuminance",
    "tamper",
  ],
  measured: ["temperature", "humidity", "pressure", "illuminance"],
};
// A door sensor: the fewest fields a sensor has.
const DOOR: SensorState = { contact: true, fields: ["contact"], measured: [] };

function device(facts: Partial<DeviceState>): DeviceState {
  return {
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
    ...facts,
  };
}

let host: ReturnType<typeof fakeHost>;
let queried: [string, object][] = [];

const show = (
  value: SensorState,
  size: keyof CardSizes | "detail" = "detail",
  more: {
    facts?: Partial<DeviceState> | null;
    extra?: Partial<Entity>;
  } = {},
) => {
  queried = [];
  const facts =
    more.facts === undefined
      ? { battery: 95, link_quality: 132, last_seen: NOW_S - 240 }
      : more.facts;
  host = fakeHost(
    [
      entity(
        SENSOR,
        "zigbee.sensor",
        { ...value },
        {
          name: "Hall",
          ...more.extra,
        },
      ),
      ...(facts === null
        ? []
        : [entity(DEVICE, "zigbee.device", { ...device(facts) })]),
    ],
    {
      answer: (_target, op, args) => {
        queried.push([op, args]);
        return SERIES;
      },
    },
  );
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={SENSOR} />
    ) : (
      <Card ui={ZigbeeUi} id={SENSOR} size={size} />
    ),
  );
};

test("the detail draws every field a sensor can have, each in its unit", () => {
  show(EVERY);
  const readings = screen.getByRole("list", { name: "Readings" });
  // The headline is the one field not among them.
  expect(within(readings).getAllByRole("listitem")).toHaveLength(
    Object.keys(FIELDS).length - 1,
  );
  for (const name of [
    "Temperature",
    "Soil moisture",
    "Reactive power, phase C",
    "Z axis",
  ])
    expect(within(readings).getAllByText(name).length).toBeGreaterThan(0);
  for (const value of [
    "20.4 °C",
    "48%",
    "1,013 hPa",
    "1,200 lx",
    "612 ppm",
    "0.021 mg/m³",
    "413 W",
    "High",
  ])
    expect(within(readings).getAllByText(value).length).toBeGreaterThan(0);
});

test("an open door is the headline of a sensor with every field, as no alarm is on", () => {
  show(EVERY, "max");
  expect(screen.getByText("Open")).toBeTruthy();
  expect(ZigbeeUi.entities["zigbee.sensor"].icon(host.entity(SENSOR))).toBe(
    DoorOpenIcon,
  );
  expect(
    ZigbeeUi.entities["zigbee.sensor"].tone?.(host.entity(SENSOR)),
  ).toBeNull();
});

test("a door sensor shows whether it is closed, and nothing else to read", () => {
  show(DOOR, "max");
  expect(screen.getByText("Closed")).toBeTruthy();
  expect(screen.getByText("Door")).toBeTruthy();
  expect(screen.queryByText("Temperature")).toBeNull();
});

test("a door sensor's detail has no readings and no history", () => {
  show(DOOR);
  expect(screen.getByText("Closed")).toBeTruthy();
  expect(screen.queryByText("History")).toBeNull();
  expect(queried).toEqual([]);
});

test("a leak takes the headline and turns the card red", () => {
  show(
    {
      water_leak: true,
      temperature: 21,
      tamper: false,
      fields: ["temperature", "water_leak", "tamper"],
      measured: ["temperature"],
    },
    "min",
  );
  expect(screen.getByText("Leak")).toBeTruthy();
  const tone = ZigbeeUi.entities["zigbee.sensor"].tone?.(host.entity(SENSOR));
  expect(tone).toEqual({ signal: "alarm" });
});

test("a tile says Detected where the detection's word would repeat its name", () => {
  show({
    water_leak: true,
    occupancy: true,
    contact: true,
    fields: ["water_leak", "occupancy", "contact"],
    measured: [],
  });
  const tiles = within(screen.getByRole("list", { name: "Readings" }));
  expect(tiles.getAllByRole("listitem").map((t) => t.textContent)).toEqual([
    "MotionDetected",
    "DoorClosed",
  ]);
});

test("an activity's word stays in the foreground, its glyph in amber; an alarm's is red", () => {
  show({
    water_leak: true,
    occupancy: true,
    fields: ["water_leak", "occupancy"],
    measured: [],
  });
  const tiles = within(screen.getByRole("list", { name: "Readings" }));
  const motion = tiles.getByRole("listitem");
  // Small words in amber fall under 4.5:1 on the light card.
  const word = within(motion).getByText("Detected");
  expect(word.className).not.toContain("text-on");
  expect(motion.querySelector("svg")!.parentElement!.className).toContain(
    "text-on-untoned",
  );
  expect(screen.getByText("Leak").className).toContain("text-destructive");
});

test("a tamper alarm wants a look: amber, and it leads", () => {
  show(
    {
      occupancy: false,
      tamper: true,
      fields: ["occupancy", "tamper"],
      measured: [],
    },
    "min",
  );
  expect(screen.getByText("Tampered with")).toBeTruthy();
  const tone = ZigbeeUi.entities["zigbee.sensor"].tone?.(host.entity(SENSOR));
  expect(tone).toEqual({ signal: "warning", level: 0.6 });
});

test("motion is an activity: lit, but no tone", () => {
  show(
    {
      occupancy: true,
      temperature: 20.4,
      fields: ["occupancy", "temperature"],
      measured: [],
    },
    "min",
  );
  expect(screen.getByText("Motion")).toBeTruthy();
  expect(
    ZigbeeUi.entities["zigbee.sensor"].tone?.(host.entity(SENSOR)),
  ).toBeNull();
});

test("a field the device has not reported yet keeps its place", () => {
  show(
    {
      temperature: 20.4,
      fields: ["temperature", "humidity", "pressure"],
      measured: [],
    },
    "default",
  );
  expect(screen.getByText("20.4 °C")).toBeTruthy();
  expect(screen.getByText("Humidity")).toBeTruthy();
  expect(screen.getAllByText("—")).toHaveLength(2);
});

test("a card names more readings as it grows, and its device's facts when tall", () => {
  const seen = (["min", "default", "max"] as const).map((size) => {
    const view = show(HALL, size);
    const found = {
      line: !!screen.queryByText(/ · /),
      readings: screen.queryAllByText("Temperature").length > 0,
      facts: !!screen.queryByRole("list", { name: "Device" }),
    };
    view.unmount();
    return found;
  });
  expect(seen).toEqual([
    { line: true, readings: false, facts: false },
    { line: false, readings: true, facts: false },
    { line: false, readings: true, facts: true },
  ]);
  expect(ZigbeeUi.entities["zigbee.sensor"].sizes).toEqual({
    min: [2, 2],
    default: [4, 2],
    max: [4, 4],
  });
});

test("a low battery and a weak link show on the card", () => {
  show(DOOR, "min", { facts: { battery: 12, link_quality: 24 } });
  expect(screen.getByRole("img", { name: "Battery low: 12%" })).toBeTruthy();
  expect(
    screen.getByRole("img", { name: "Weak link to the network" }),
  ).toBeTruthy();
});

test("a healthy device marks nothing", () => {
  show(DOOR, "min");
  expect(screen.queryByRole("img")).toBeNull();
});

test("the detail lists the device's battery, link quality and last seen", () => {
  show(DOOR, "detail", {
    facts: { battery: 12, link_quality: 24, last_seen: NOW_S - 240 },
  });
  expect(screen.getByText("12%, low")).toBeTruthy();
  expect(screen.getByText("24 of 255, weak")).toBeTruthy();
  expect(screen.getByText("4 minutes ago")).toBeTruthy();
});

test("an unavailable sensor says since when it was last seen", () => {
  show(DOOR, "min", {
    extra: { state: { value: { ...DOOR }, status: "offline", at: 0 } },
    facts: { last_seen: NOW_S - 3 * 3600 },
  });
  expect(screen.getByText("Unavailable, last seen 3 hours ago")).toBeTruthy();
});

test("a sensor whose device is not in Shelter shows its fields, and no facts", () => {
  const card = show(HALL, "max", { facts: null });
  expect(screen.getByText("Motion")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Device" })).toBeNull();
  expect(screen.queryByRole("img")).toBeNull();
  card.unmount();
  show(DOOR, "detail", {
    facts: null,
    extra: { state: { value: { ...DOOR }, status: "offline", at: 0 } },
  });
  expect(screen.getByText("Unavailable")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Device" })).toBeNull();
});

test("a sensor that has reported no field yet says so, with a plain icon", () => {
  show({ fields: [], measured: [] }, "default");
  expect(screen.getByText("This sensor has nothing to show yet.")).toBeTruthy();
  expect(ZigbeeUi.entities["zigbee.sensor"].icon(host.entity(SENSOR))).toBe(
    BroadcastIcon,
  );
});

test("an unavailable sensor with no field yet says so, and since when", () => {
  const empty: SensorState = { fields: [], measured: [] };
  show(empty, "min", {
    extra: { state: { value: { ...empty }, status: "offline", at: 0 } },
    facts: { last_seen: NOW_S - 3 * 3600 },
  });
  expect(screen.getByText("This sensor has nothing to show yet.")).toBeTruthy();
  expect(screen.getByText("Unavailable, last seen 3 hours ago")).toBeTruthy();
});

test("an unavailable sensor's alarm does not tone its card", () => {
  const leak: SensorState = {
    water_leak: true,
    fields: ["water_leak"],
    measured: [],
  };
  show(leak, "min", {
    extra: { state: { value: { ...leak }, status: "offline", at: 0 } },
  });
  expect(
    ZigbeeUi.entities["zigbee.sensor"].tone?.(host.entity(SENSOR)),
  ).toBeNull();
});

test("the detail charts each stored field over a chosen range", async () => {
  show(EVERY);
  await waitFor(() => expect(queried).toHaveLength(1));
  expect(queried[0]).toEqual([
    "zigbee.sensor.history",
    expect.objectContaining({ field: "temperature" }),
  ]);
  fireEvent.click(screen.getByRole("radio", { name: "Humidity" }));
  await waitFor(() =>
    expect(queried.at(-1)?.[1]).toMatchObject({ field: "humidity" }),
  );
  fireEvent.click(screen.getByRole("radio", { name: "30 days" }));
  await waitFor(() =>
    expect(
      Date.now() / 1000 - (queried.at(-1)![1] as { since: number }).since,
    ).toBeGreaterThanOrEqual(30 * 86400),
  );
});

test("the card speaks Greek", () => {
  show(DOOR, "min");
  act(() => host.setLocale("el"));
  expect(screen.getAllByText("Κλειστή").length).toBe(1);
});

test("the readings follow the headline, and a tamper switch that is fine comes last", () => {
  show(HALL);
  expect(screen.getByText("Motion")).toBeTruthy();
  const tiles = within(screen.getByRole("list", { name: "Readings" }))
    .getAllByRole("listitem")
    .map((tile) => tile.textContent);
  expect(tiles).toEqual([
    "Temperature20.4 °C",
    "Humidity48%",
    "Pressure1,013 hPa",
    "Light120 lx",
    "TamperIntact",
  ]);
});
