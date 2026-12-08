import { type Entity, intlTag, stateOf, useLocale } from "@shelter/sdk";
import { useMemo } from "react";
import { isOffline } from "./calls";
import { type FirmwareStatus, firmwareOf } from "./FirmwareSection";
import { isBatteryPowered, isLowBattery, isWeakLink } from "./presence";
import type { DeviceInfo, DeviceState } from "./types.gen";

export function useNameCollator(): Intl.Collator {
  const locale = useLocale();
  return useMemo(
    () =>
      new Intl.Collator(intlTag(locale), {
        numeric: true,
        sensitivity: "base",
      }),
    [locale],
  );
}

export const SORT_KEYS = [
  "name",
  "type",
  "battery",
  "link",
  "seen",
  "firmware",
  "availability",
] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export const DEVICE_TYPES = ["Router", "EndDevice", "GreenPower"] as const;
type DeviceType = (typeof DEVICE_TYPES)[number];

export const POWERS = ["battery", "mains"] as const;
export type Power = (typeof POWERS)[number];

export const AVAILABILITIES = ["available", "unavailable"] as const;
export type Availability = (typeof AVAILABILITIES)[number];

export const ATTENTIONS = ["battery", "link", "update", "interview"] as const;
export type Attention = (typeof ATTENTIONS)[number];

export interface FleetView {
  sort: SortKey;
  descending: boolean;
  type: DeviceType | null;
  power: Power | null;
  availability: Availability | null;
  attention: Attention | null;
}

export const ALL_DEVICES: FleetView = {
  sort: "name",
  descending: false,
  type: null,
  power: null,
  availability: null,
  attention: null,
};

export interface FleetDevice {
  entity: Entity;
  state: DeviceState | null;
  available: boolean;
  power: Power | null;
  firmware: FirmwareStatus | null;
  attention: readonly Attention[];
}

const UPDATE_KINDS: readonly FirmwareStatus["kind"][] = [
  "available",
  "scheduled",
  "updating",
];

export function fleetOf(devices: readonly Entity[]): FleetDevice[] {
  return devices.map((entity) => {
    const state = stateOf<DeviceState>(entity);
    const firmware = state ? firmwareOf(state.info) : null;
    return {
      entity,
      state,
      available: !isOffline(entity),
      power: state ? powerOf(state.info) : null,
      firmware,
      attention: state ? attentionOf(state, firmware) : [],
    };
  });
}

function powerOf(info: DeviceInfo): Power | null {
  if (info.power_source == null) return null;
  return isBatteryPowered(info) ? "battery" : "mains";
}

function attentionOf(
  state: DeviceState,
  firmware: FirmwareStatus | null,
): Attention[] {
  const found: Attention[] = [];
  if (isLowBattery(state.battery)) found.push("battery");
  if (isWeakLink(state.link_quality)) found.push("link");
  if (firmware && UPDATE_KINDS.includes(firmware.kind)) found.push("update");
  if (state.info.interview_state === "FAILED") found.push("interview");
  return found;
}

export interface FleetCounts {
  all: number;
  unavailable: number;
  attention: Record<Attention, number>;
}

export function countsOf(fleet: readonly FleetDevice[]): FleetCounts {
  const attention = { battery: 0, link: 0, update: 0, interview: 0 };
  for (const device of fleet)
    for (const need of device.attention) attention[need] += 1;
  return {
    all: fleet.length,
    unavailable: fleet.filter((device) => !device.available).length,
    attention,
  };
}

function searchText({ entity, state }: FleetDevice): string {
  const info = state?.info;
  return [
    entity.name,
    info?.model,
    info?.model_id,
    info?.vendor,
    info?.manufacturer,
    info?.ieee_address,
  ]
    .filter((part) => part != null)
    .join(" ")
    .toLowerCase();
}

export function filterFleet(
  fleet: readonly FleetDevice[],
  view: FleetView,
  search: string,
): FleetDevice[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return fleet.filter((device) => {
    if (view.type !== null && device.state?.info.device_type !== view.type)
      return false;
    if (view.power !== null && device.power !== view.power) return false;
    if (
      view.availability !== null &&
      device.available !== (view.availability === "available")
    )
      return false;
    if (view.attention !== null && !device.attention.includes(view.attention))
      return false;
    if (words.length === 0) return true;
    const text = searchText(device);
    return words.every((word) => text.includes(word));
  });
}

// An update in hand first, then one that waits; a device that cannot say last.
const FIRMWARE_RANK: Record<FirmwareStatus["kind"], number> = {
  updating: 0,
  available: 1,
  scheduled: 2,
  current: 3,
  unchecked: 4,
  unsupported: 5,
};

function sortValue(device: FleetDevice, key: SortKey): number | string | null {
  const { state } = device;
  switch (key) {
    case "name":
      return device.entity.name;
    case "type": {
      if (!state) return null;
      const rank = DEVICE_TYPES.findIndex(
        (type) => type === state.info.device_type,
      );
      return rank === -1 ? DEVICE_TYPES.length : rank;
    }
    case "battery":
      return state?.battery ?? null;
    case "link":
      return state?.link_quality ?? null;
    case "seen":
      return state?.last_seen ?? null;
    case "firmware":
      return device.firmware ? FIRMWARE_RANK[device.firmware.kind] : null;
    case "availability":
      // Unavailable first: what an ascending sort brings up is what wants a look.
      return device.available ? 1 : 0;
  }
}

export function sortFleet(
  fleet: readonly FleetDevice[],
  view: FleetView,
  collator: Intl.Collator,
): FleetDevice[] {
  const direction = view.descending ? -1 : 1;
  const byName = (a: FleetDevice, b: FleetDevice) =>
    collator.compare(a.entity.name, b.entity.name) ||
    a.entity.id.localeCompare(b.entity.id);
  return [...fleet].sort((a, b) => {
    const one = sortValue(a, view.sort);
    const other = sortValue(b, view.sort);
    if (one === null || other === null) {
      if (one !== other) return one === null ? 1 : -1;
      return byName(a, b);
    }
    const order =
      typeof one === "string" && typeof other === "string"
        ? collator.compare(one, other)
        : Number(one) - Number(other);
    return order * direction || byName(a, b);
  });
}

export function filterCount(view: FleetView): number {
  return [view.type, view.power, view.availability, view.attention].filter(
    (filter) => filter !== null,
  ).length;
}

export function withoutFilters(view: FleetView): FleetView {
  return {
    ...view,
    type: null,
    power: null,
    availability: null,
    attention: null,
  };
}

// The route's parts: `by-<key>`, `desc`, and `<filter>-<value>` for each filter set.
const DESCENDING = "desc";

export function pick<T extends string>(
  choices: readonly T[],
  value: string | undefined,
): T | null {
  return choices.find((choice) => choice === value) ?? null;
}

export function viewOf(path: readonly string[]): FleetView {
  const part = (name: string) =>
    path
      .find((segment) => segment.startsWith(`${name}-`))
      ?.slice(name.length + 1);
  return {
    sort: pick(SORT_KEYS, part("by")) ?? "name",
    descending: path.includes(DESCENDING),
    type: pick(DEVICE_TYPES, part("type")),
    power: pick(POWERS, part("power")),
    availability: pick(AVAILABILITIES, part("availability")),
    attention: pick(ATTENTIONS, part("attention")),
  };
}

export function placeOf(view: FleetView): string[] {
  const filters = [
    ["type", view.type],
    ["power", view.power],
    ["availability", view.availability],
    ["attention", view.attention],
  ] as const;
  return [
    ...(view.sort === "name" ? [] : [`by-${view.sort}`]),
    ...(view.descending ? [DESCENDING] : []),
    ...filters.flatMap(([name, value]) =>
      value === null ? [] : [`${name}-${value}`],
    ),
  ];
}
