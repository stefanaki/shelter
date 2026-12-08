import { stateOf, type Entity } from "@shelter/sdk";
import {
  BINDABLE_CLUSTERS,
  isBindable,
  rowKey,
  rowsOf,
  type BindingRow,
} from "./bindings";
import {
  endpointName,
  endpointOf,
  matchesWords,
  modelLine,
  type Endpoint,
} from "./groups";
import type { Translate } from "./i18n";
import type {
  BindingTarget,
  Cluster,
  DeviceEndpoint,
  DeviceState,
  GroupState,
  ZigbeeBindArgs,
} from "./types.gen";

const COMMANDS: readonly Cluster[] = [
  "genOnOff",
  "genLevelCtrl",
  "lightingColorCtrl",
  "closuresWindowCovering",
];

export function sendingEndpoints(state: DeviceState): DeviceEndpoint[] {
  return state.endpoints.filter((endpoint) =>
    endpoint.output_clusters.some(isBindable),
  );
}

function bindsTo(
  cluster: Cluster,
  source: DeviceEndpoint,
  target: DeviceEndpoint,
): boolean {
  return (
    (target.input_clusters.includes(cluster) &&
      source.output_clusters.includes(cluster)) ||
    (source.input_clusters.includes(cluster) &&
      target.output_clusters.includes(cluster))
  );
}

function sharedWithEndpoint(
  source: DeviceEndpoint,
  target: DeviceEndpoint,
): Cluster[] {
  return BINDABLE_CLUSTERS.filter((cluster) =>
    bindsTo(cluster, source, target),
  );
}

function sharedWithGroup(source: DeviceEndpoint): Cluster[] {
  return BINDABLE_CLUSTERS.filter(
    (cluster) =>
      source.input_clusters.includes(cluster) ||
      source.output_clusters.includes(cluster),
  );
}

function memberEndpoints(
  group: Entity,
  candidates: readonly Endpoint[],
): DeviceEndpoint[] | null {
  const members = stateOf<GroupState>(group)?.members ?? [];
  const found: DeviceEndpoint[] = [];
  for (const member of members) {
    const candidate = candidates.find((each) => each.entity.id === member);
    const endpoints = stateOf<DeviceState>(candidate?.device)?.endpoints;
    if (candidate === undefined || endpoints === undefined) return null;
    found.push(
      ...(candidate.number === null
        ? endpoints
        : endpoints.filter((e) => e.endpoint === candidate.number)),
    );
  }
  return members.length === 0 ? null : found;
}

export type BindChoice =
  | {
      kind: "device";
      device: Entity;
      ieee: string;
      endpoint: DeviceEndpoint;
      several: boolean;
      shared: Cluster[];
      bound: Cluster[];
    }
  | {
      kind: "group";
      group: Entity;
      groupId: number;
      shared: Cluster[];
      bound: Cluster[];
      members: DeviceEndpoint[] | null;
    };

export function choiceKey(choice: BindChoice): string {
  return choice.kind === "group"
    ? `group ${choice.groupId}`
    : `${choice.ieee} ${choice.endpoint.endpoint}`;
}

function endpointTarget(ieee: string, endpoint: number): BindingTarget {
  return { type: "endpoint", ieee_address: ieee, endpoint, coordinator: false };
}

export function boundOf(
  source: DeviceEndpoint,
  target: BindingTarget,
  shared: readonly Cluster[],
): Cluster[] {
  const key = rowKey(source.endpoint, target);
  const bound = rowsOf(source).find((row) => row.key === key)?.clusters ?? [];
  return shared.filter((cluster) => bound.includes(cluster));
}

export function groupChoices(
  source: DeviceEndpoint,
  groups: readonly Entity[],
  candidates: readonly Endpoint[],
): BindChoice[] {
  return groups.flatMap((group) => {
    const groupId = stateOf<GroupState>(group)?.group_id;
    if (groupId === undefined) return [];
    const shared = sharedWithGroup(source);
    if (shared.length === 0) return [];
    const bound = boundOf(source, { type: "group", group_id: groupId }, shared);
    const members = memberEndpoints(group, candidates);
    return [{ kind: "group", group, groupId, shared, bound, members }];
  });
}

export interface DeviceChoices {
  device: Entity;
  choices: BindChoice[];
}

export function deviceChoices(
  source: DeviceEndpoint,
  sourceDevice: Entity,
  devices: readonly Entity[],
): DeviceChoices[] {
  return devices.flatMap((device) => {
    const state = stateOf<DeviceState>(device);
    if (device.id === sourceDevice.id || state === null) return [];
    const several = state.endpoints.length > 1;
    const choices = state.endpoints.flatMap((endpoint): BindChoice[] => {
      const shared = sharedWithEndpoint(source, endpoint);
      if (shared.length === 0) return [];
      const ieee = state.info.ieee_address;
      const target = endpointTarget(ieee, endpoint.endpoint);
      const bound = boundOf(source, target, shared);
      return [
        { kind: "device", device, ieee, endpoint, several, shared, bound },
      ];
    });
    return choices.length === 0 ? [] : [{ device, choices }];
  });
}

export function choiceMatches(
  choice: BindChoice,
  search: string,
  t: Translate,
): boolean {
  if (choice.kind === "group")
    return matchesWords([choice.group.name, String(choice.groupId)], search);
  return matchesWords(
    [
      choice.device.name,
      modelLine(choice.device, t),
      choice.ieee,
      choice.endpoint.name,
    ],
    search,
  );
}

export function bindingTarget(choice: BindChoice): BindingTarget {
  return choice.kind === "group"
    ? { type: "group", group_id: choice.groupId }
    : endpointTarget(choice.ieee, choice.endpoint.endpoint);
}

export function memberTakes(
  source: DeviceEndpoint,
  choice: BindChoice,
  cluster: Cluster,
): boolean | null {
  if (choice.kind === "device" || choice.members === null) return null;
  return choice.members.some((member) => bindsTo(cluster, source, member));
}

export function firstChoice(
  source: DeviceEndpoint,
  choice: BindChoice,
): Cluster[] {
  const open = choice.shared.filter(
    (cluster) =>
      !choice.bound.includes(cluster) &&
      memberTakes(source, choice, cluster) !== false,
  );
  const commands = open.filter(
    (cluster) =>
      COMMANDS.includes(cluster) && source.output_clusters.includes(cluster),
  );
  return commands.length > 0 ? commands : open;
}

export function targetWords(choice: BindChoice, t: Translate): string {
  if (choice.kind === "group") return choice.group.name;
  if (!choice.several) return choice.device.name;
  return t("bindings.sourceEndpoint", {
    device: choice.device.name,
    endpoint: endpointName(choice.endpoint.name, choice.endpoint.endpoint, t),
  });
}

export function bindCall(
  source: Entity,
  endpoint: DeviceEndpoint,
  choice: BindChoice,
  clusters: Cluster[],
): { args: ZigbeeBindArgs; row: BindingRow } {
  const target = bindingTarget(choice);
  const from = {
    source: source.id,
    source_endpoint: endpoint.endpoint,
    clusters,
  };
  const args: ZigbeeBindArgs =
    choice.kind === "group"
      ? { ...from, to: choice.group.id }
      : {
          ...from,
          to: choice.device.id,
          to_endpoint: choice.endpoint.endpoint,
        };
  const row: BindingRow = {
    key: rowKey(endpoint.endpoint, target),
    endpoint: endpoint.endpoint,
    target,
    clusters,
  };
  return { args, row };
}

export function candidateEndpoints(
  candidates: readonly Entity[],
  devices: readonly Entity[],
): Endpoint[] {
  const byId = new Map(devices.map((device) => [device.id, device]));
  return candidates.map((entity) => endpointOf(entity, byId));
}
