import {
  FanIcon,
  FlameIcon,
  PowerIcon,
  SnowflakeIcon,
  ThermometerSimpleIcon,
} from "@phosphor-icons/react";
import { intlTag, type IconType, type Locale } from "@shelter/sdk";
import type { MessageKey } from "./i18n";
import type {
  ClimateState,
  DeviceState,
  DeviceValue,
  SetpointRange,
} from "./types.gen";

export type SetpointKind = "heating" | "cooling";

const STEP = 0.5;
// Zigbee2MQTT's word for a thermostat that is switched off.
const OFF = "off";
// The child lock of a Tuya thermostat, and the keypad lockout of the ZCL's user interface.
const CHILD_LOCK = "child_lock";
const KEYPAD_LOCKOUT = "keypad_lockout";
const UNLOCKED = "unlock";

export function setpointOf(v: ClimateState, kind: SetpointKind): number | null {
  return (kind === "heating" ? v.heating_setpoint : v.cooling_setpoint) ?? null;
}

export function rangeOf(
  v: ClimateState,
  kind: SetpointKind,
): SetpointRange | null {
  return (kind === "heating" ? v.heating_range : v.cooling_range) ?? null;
}

export function setpointsOf(v: ClimateState): SetpointKind[] {
  const kinds: SetpointKind[] = ["heating", "cooling"];
  return kinds.filter((kind) => rangeOf(v, kind) !== null);
}

export function leadingSetpoint(v: ClimateState): SetpointKind | null {
  const kinds = setpointsOf(v);
  if (v.system_mode === "cool" && kinds.includes("cooling")) return "cooling";
  return kinds[0] ?? null;
}

export function stepOf(range: SetpointRange): number {
  return range.step != null && range.step > 0 ? range.step : STEP;
}

export function snapped(value: number, range: SetpointRange): number {
  const step = stepOf(range);
  const steps = Math.round((value - range.min) / step);
  const onGrid = range.min + steps * step;
  const within = Math.min(range.max, Math.max(range.min, onGrid));
  // The grid's sums drift in binary: 20.000000000000004.
  return Math.round(within * 100) / 100;
}

export function stepped(
  value: number | null,
  by: 1 | -1,
  range: SetpointRange,
  room: number | null,
): number {
  if (value === null)
    return snapped(room ?? (range.min + range.max) / 2, range);
  return snapped(value + by * stepOf(range), range);
}

export function formatDegrees(
  value: number | null | undefined,
  locale: Locale,
): string {
  if (value == null) return "—";
  return new Intl.NumberFormat(intlTag(locale), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatTemperature(
  value: number | null | undefined,
  locale: Locale,
): string {
  return value == null ? "—" : `${formatDegrees(value, locale)} °C`;
}

type Activity = "heating" | "cooling" | "fan" | "idle" | "off";

export function activityOf(v: ClimateState): Activity | null {
  if (v.system_mode === OFF) return "off";
  switch (v.running_state) {
    case "heat":
      return "heating";
    case "cool":
      return "cooling";
    case "fan_only":
      return "fan";
    case "idle":
      return "idle";
    default:
      return null;
  }
}

export const ACTIVITY_LOOK: Record<
  Activity,
  { icon: IconType; colour: string; word: MessageKey }
> = {
  heating: { icon: FlameIcon, colour: "text-heat", word: "climate.heating" },
  cooling: {
    icon: SnowflakeIcon,
    colour: "text-cool",
    word: "climate.cooling",
  },
  fan: { icon: FanIcon, colour: "text-muted-foreground", word: "climate.fan" },
  idle: {
    icon: ThermometerSimpleIcon,
    colour: "text-muted-foreground",
    word: "climate.idle",
  },
  off: {
    icon: PowerIcon,
    colour: "text-muted-foreground",
    word: "climate.off",
  },
};

function lockValue(device: DeviceState): DeviceValue | undefined {
  return [...device.values, ...device.config].find(
    ({ expose }) =>
      expose.property === CHILD_LOCK || expose.property === KEYPAD_LOCKOUT,
  );
}

export function childLockOf(device: DeviceState | null): boolean | null {
  if (!device) return null;
  const found = lockValue(device);
  if (found === undefined || found.value == null) return null;
  if (found.expose.property === CHILD_LOCK)
    return found.value === found.expose.value_on;
  // The keypad lockout names its levels: `lock1`, `lock2`, or one `lock`.
  return found.value !== UNLOCKED;
}
