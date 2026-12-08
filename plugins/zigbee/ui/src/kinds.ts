import {
  BroadcastIcon,
  CellTowerIcon,
  CirclesFourIcon,
  CpuIcon,
  FanIcon,
  HandTapIcon,
  LightbulbIcon,
  LockSimpleIcon,
  PipeIcon,
  RowsIcon,
  SirenIcon,
  ThermometerSimpleIcon,
  ToggleRightIcon,
} from "@phosphor-icons/react";
import { useEntities, type Entity, type IconType } from "@shelter/sdk";
import { useCallback } from "react";
import { deviceIdOf } from "./presence";
import type { DeviceInfo } from "./types.gen";

export const KIND_ICON = {
  "zigbee.light": LightbulbIcon,
  "zigbee.switch": ToggleRightIcon,
  "zigbee.group": CirclesFourIcon,
  "zigbee.cover": RowsIcon,
  "zigbee.lock": LockSimpleIcon,
  "zigbee.sensor": BroadcastIcon,
  "zigbee.siren": SirenIcon,
  "zigbee.climate": ThermometerSimpleIcon,
  "zigbee.fan": FanIcon,
  "zigbee.valve": PipeIcon,
  "zigbee.remote": HandTapIcon,
} as const satisfies Record<string, IconType>;

type Kind = keyof typeof KIND_ICON;

function isKind(type: string): type is Kind {
  return Object.hasOwn(KIND_ICON, type);
}

export function useKindIcon(device: Entity, info: DeviceInfo | null): IconType {
  const madeFrom = useCallback(
    (e: Entity) => e.id !== device.id && deviceIdOf(e) === device.id,
    [device.id],
  );
  const typed = useEntities(madeFrom);
  for (const e of typed) {
    const kind = e.types.find(isKind);
    if (kind !== undefined) return KIND_ICON[kind];
  }
  return info?.device_type === "Router" ? CellTowerIcon : CpuIcon;
}
