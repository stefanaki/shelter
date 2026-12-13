import { stateOf, useEntities, type Entity } from "@shelter/sdk";
import { useMemo } from "react";
import { modelAndMaker } from "./DeviceIdentity";
import { deviceIdOf } from "./presence";
import type { Translate } from "./i18n";
import type {
  DeviceState,
  GroupState,
  LightState,
  SwitchState,
} from "./types.gen";

export const GROUPS_PAGE = "groups";

const MEMBER_TYPES = ["zigbee.light", "zigbee.switch"] as const;

export function useConnectionGroups(connection: string): Entity[] {
  return useEntities(
    useMemo(() => ({ connection, type: "zigbee.group" }), [connection]),
  );
}

export function useMemberCandidates(connection: string): Entity[] {
  return useEntities(
    useMemo(
      () => (e: Entity) =>
        e.connection === connection &&
        e.types.some((type) =>
          (MEMBER_TYPES as readonly string[]).includes(type),
        ),
      [connection],
    ),
  );
}

export function byName(collator: Intl.Collator) {
  return (a: Entity, b: Entity) => collator.compare(a.name, b.name);
}

export interface Endpoint {
  entity: Entity;
  device: Entity | undefined;
  name: string | null;
  number: number | null;
}

export function endpointOf(
  entity: Entity,
  devices: ReadonlyMap<string, Entity>,
): Endpoint {
  const device = devices.get(deviceIdOf(entity));
  const name = stateOf<LightState | SwitchState>(entity)?.endpoint ?? null;
  const number =
    name === null
      ? null
      : (stateOf<DeviceState>(device)?.endpoints.find(
          (endpoint) => endpoint.name === name,
        )?.endpoint ?? null);
  return { entity, device, name, number };
}

export interface DeviceEndpoints {
  key: string;
  device: Entity | undefined;
  name: string;
  endpoints: Endpoint[];
}

export function byDevice(
  endpoints: readonly Endpoint[],
  collator: Intl.Collator,
): DeviceEndpoints[] {
  const found = new Map<string, DeviceEndpoints>();
  for (const endpoint of endpoints) {
    const key = endpoint.device?.id ?? endpoint.entity.id;
    const known = found.get(key);
    if (known) known.endpoints.push(endpoint);
    else
      found.set(key, {
        key,
        device: endpoint.device,
        name: endpoint.device?.name ?? endpoint.entity.name,
        endpoints: [endpoint],
      });
  }
  return [...found.values()].sort((a, b) => collator.compare(a.name, b.name));
}

export function modelLine(
  device: Entity | undefined,
  t: Translate,
): string | null {
  const info = stateOf<DeviceState>(device)?.info;
  return info ? modelAndMaker(info, t) : null;
}

/** A group by what it is and how many it holds, never its Zigbee ID, an identifier. */
export function groupLine(group: Entity, t: Translate): string {
  const count = stateOf<GroupState>(group)?.members.length ?? 0;
  return [
    t("bindings.groupLine"),
    count === 0
      ? t("groups.empty")
      : t(count === 1 ? "groups.membersOne" : "groups.members", { count }),
  ].join(" · ");
}

export function endpointWords(endpoint: Endpoint, t: Translate): string | null {
  const { name, number } = endpoint;
  if (name === null) return null;
  return number === null ? name : endpointName(name, number, t);
}

export function endpointName(
  name: string | null,
  number: number,
  t: Translate,
): string {
  return name === null
    ? t("endpoint.number", { number })
    : t("endpoint.named", { name, number });
}

export function matchesSearch(
  device: DeviceEndpoints,
  endpoint: Endpoint,
  search: string,
  t: Translate,
): boolean {
  return matchesWords(
    [
      device.name,
      modelLine(device.device, t),
      stateOf<DeviceState>(device.device)?.info.ieee_address,
      endpoint.name,
      endpoint.entity.name,
    ],
    search,
  );
}

export function matchesWords(
  parts: readonly (string | null | undefined)[],
  search: string,
): boolean {
  const words = search.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const haystack = parts
    .filter((part) => part != null)
    .join(" ")
    .toLocaleLowerCase();
  return words.every((word) => haystack.includes(word));
}

export function membersOf(group: Entity): readonly string[] {
  return stateOf<GroupState>(group)?.members ?? NO_MEMBERS;
}

const NO_MEMBERS: readonly string[] = [];
