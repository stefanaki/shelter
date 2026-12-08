import { render, screen, within } from "@testing-library/react";
import type { CardSizes, Entity } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { describe, expect, test } from "vitest";
import ZigbeeUi from "./index";
import { deviceIdOf } from "./presence";
import type {
  CoverState,
  DeviceState,
  GroupState,
  LightState,
  SwitchState,
} from "./types.gen";

const IEEE = "0x00124b0029f1c2d3";
const DEVICE = `zigbee.${IEEE}`;
const NOW_S = Date.now() / 1000;
const HEALTHY = { battery: 95, link_quality: 132, last_seen: NOW_S - 240 };
const POOR = { battery: 12, link_quality: 24, last_seen: NOW_S - 240 };

interface Kind {
  type: string;
  id: string;
  value: LightState | SwitchState | CoverState | GroupState;
  tall: keyof CardSizes | null;
}

const LIGHT: LightState = {
  on: true,
  brightness: 64,
  color_temp: 2900,
  color_temp_range: { min: 2203, max: 6535 },
  effects: ["blink"],
  features: { brightness: true, color: true },
};
const SWITCH: SwitchState = { on: true, power: 412.6, measured: ["power"] };
const COVER: CoverState = {
  state: "open",
  position: 60,
  tilt: 30,
  features: { position: true, tilt: true },
};

const KINDS: Kind[] = [
  { type: "zigbee.light", id: `${DEVICE}-light`, value: LIGHT, tall: "max" },
  { type: "zigbee.switch", id: `${DEVICE}-switch`, value: SWITCH, tall: null },
  { type: "zigbee.cover", id: `${DEVICE}-cover`, value: COVER, tall: "max" },
];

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

const show = (
  kind: Kind,
  size: keyof CardSizes | "detail",
  more: {
    facts?: Partial<DeviceState> | null;
    deviceId?: string;
    extra?: Partial<Entity>;
  } = {},
) => {
  const facts = more.facts === undefined ? HEALTHY : more.facts;
  const deviceId = more.deviceId ?? DEVICE;
  fakeHost([
    entity(
      kind.id,
      kind.type,
      { ...kind.value },
      { name: "Hall", ...more.extra },
    ),
    ...(facts === null
      ? []
      : [entity(deviceId, "zigbee.device", { ...device(facts) })]),
  ]);
  return render(
    size === "detail" ? (
      <Detail ui={ZigbeeUi} id={kind.id} />
    ) : (
      <Card ui={ZigbeeUi} id={kind.id} size={size} />
    ),
  );
};

const offline = (kind: Kind): Partial<Entity> => ({
  state: { value: { ...kind.value }, status: "offline", at: 0 },
});
const marks = () => ({
  battery: !!screen.queryByRole("img", { name: "Battery low: 12%" }),
  link: !!screen.queryByRole("img", { name: "Weak link to the network" }),
});
const factsList = () => screen.queryByRole("list", { name: "Device" });

describe.each(KINDS)("$type", (kind) => {
  test("a short card marks a low battery and a weak link beside its state", () => {
    show(kind, "min", { facts: POOR });
    expect(marks()).toEqual({ battery: true, link: true });
    expect(factsList()).toBeNull();
  });

  test("a healthy device marks nothing", () => {
    show(kind, "min");
    expect(marks()).toEqual({ battery: false, link: false });
  });

  test("the detail lists the device's battery, link quality and last seen", () => {
    show(kind, "detail", { facts: POOR });
    const facts = within(factsList()!);
    expect(facts.getByText("12%, low")).toBeTruthy();
    expect(facts.getByText("24 of 255, weak")).toBeTruthy();
    expect(facts.getByText("4 minutes ago")).toBeTruthy();
    expect(marks()).toEqual({ battery: false, link: false });
  });

  test("an unavailable entity says since when it was last seen", () => {
    const facts = { last_seen: NOW_S - 3 * 3600 };
    const card = show(kind, "min", { facts, extra: offline(kind) });
    expect(screen.getByText("Unavailable, last seen 3 hours ago")).toBeTruthy();
    card.unmount();
    show(kind, "detail", { facts, extra: offline(kind) });
    const list = factsList()!;
    const lines = screen
      .getAllByText("Unavailable, last seen 3 hours ago")
      .filter((line) => !list.contains(line));
    expect(lines).toHaveLength(1);
  });

  test("an entity whose device is not in Shelter shows no facts", () => {
    const card = show(kind, kind.tall ?? "max", { facts: null });
    expect(factsList()).toBeNull();
    card.unmount();
    show(kind, "detail", { facts: null, extra: offline(kind) });
    expect(screen.getByText("Unavailable")).toBeTruthy();
    expect(factsList()).toBeNull();
  });
});

describe.each(KINDS.filter((kind) => kind.tall !== null))(
  "$type, tall",
  (kind) => {
    test("a tall card has the device's facts at its foot, and no marks", () => {
      show(kind, kind.tall!, { facts: POOR });
      const line = within(factsList()!);
      expect(line.getByText("12%")).toBeTruthy();
      expect(line.getByText("Weak")).toBeTruthy();
      expect(line.getByText("4 minutes ago")).toBeTruthy();
      expect(marks()).toEqual({ battery: false, link: false });
    });
  },
);

test("a group has no device of its own, so it shows no facts", () => {
  const GROUP = "zigbee.group-1";
  const lights: GroupState = {
    group_id: 1,
    kind: "light",
    on: true,
    brightness: 40,
    members: [],
  };
  const group = { type: "zigbee.group", id: GROUP, value: lights, tall: null };
  // Where a typed entity's device would be, were the group one.
  const deviceId = deviceIdOf(entity(GROUP, "zigbee.group"));
  const card = show(group, "max", { facts: POOR, deviceId });
  expect(factsList()).toBeNull();
  expect(marks()).toEqual({ battery: false, link: false });
  card.unmount();
  show(group, "detail", { facts: POOR, deviceId });
  expect(factsList()).toBeNull();
});
