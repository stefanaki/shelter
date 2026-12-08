import { type Entity, type Locale, intlTag, stateOf } from "@shelter/sdk";
import type { MessageKey, Translate } from "./i18n";
import type {
  BindingTarget,
  Cluster,
  DeviceEndpoint,
  DeviceState,
  GroupState,
  ZigbeeUnbindArgs,
} from "./types.gen";
import { useEffect, useRef } from "react";

export const BINDINGS = "bindings";

const TARGETS_NAMED = 2;

const BINDABLE: Record<Cluster, MessageKey> = {
  genOnOff: "cluster.genOnOff",
  genLevelCtrl: "cluster.genLevelCtrl",
  lightingColorCtrl: "cluster.lightingColorCtrl",
  genScenes: "cluster.genScenes",
  closuresWindowCovering: "cluster.closuresWindowCovering",
  hvacThermostat: "cluster.hvacThermostat",
  msIlluminanceMeasurement: "cluster.msIlluminanceMeasurement",
  msTemperatureMeasurement: "cluster.msTemperatureMeasurement",
  msRelativeHumidity: "cluster.msRelativeHumidity",
  msSoilMoisture: "cluster.msSoilMoisture",
  msCO2: "cluster.msCO2",
};

const REPORTED: Partial<Record<string, MessageKey>> = {
  genPowerCfg: "cluster.genPowerCfg",
  msOccupancySensing: "cluster.msOccupancySensing",
  msPressureMeasurement: "cluster.msPressureMeasurement",
  closuresDoorLock: "cluster.closuresDoorLock",
  ssIasZone: "cluster.ssIasZone",
  seMetering: "cluster.seMetering",
  haElectricalMeasurement: "cluster.haElectricalMeasurement",
  hvacFanCtrl: "cluster.hvacFanCtrl",
};

export function isBindable(cluster: string): cluster is Cluster {
  return Object.hasOwn(BINDABLE, cluster);
}

export const BINDABLE_CLUSTERS: readonly Cluster[] =
  Object.keys(BINDABLE).filter(isBindable);

export function clusterName(cluster: string, t: Translate): string {
  const key = isBindable(cluster) ? BINDABLE[cluster] : REPORTED[cluster];
  return key === undefined ? cluster : t(key);
}

export function clusterList(
  clusters: readonly string[],
  t: Translate,
  locale: Locale,
): string {
  return new Intl.ListFormat(intlTag(locale), { type: "conjunction" }).format(
    clusters.map((cluster) => clusterName(cluster, t)),
  );
}

export interface BindingRow {
  key: string;
  endpoint: number;
  target: BindingTarget;
  clusters: string[];
}

export function rowKey(endpoint: number, target: BindingTarget): string {
  const to =
    target.type === "group"
      ? `group ${target.group_id}`
      : `${target.ieee_address} ${target.endpoint}`;
  return `${endpoint} ${to}`;
}

export function rowsOf(endpoint: DeviceEndpoint): BindingRow[] {
  const rows = new Map<string, BindingRow>();
  for (const binding of endpoint.bindings) {
    const key = rowKey(endpoint.endpoint, binding.target);
    const row = rows.get(key);
    if (row) row.clusters.push(binding.cluster);
    else
      rows.set(key, {
        key,
        endpoint: endpoint.endpoint,
        target: binding.target,
        clusters: [binding.cluster],
      });
  }
  return [...rows.values()];
}

export function rowsWithArriving(
  endpoint: DeviceEndpoint,
  arriving: ReadonlyMap<string, BindingRow>,
): BindingRow[] {
  const rows = rowsOf(endpoint);
  for (const row of arriving.values()) {
    if (row.endpoint !== endpoint.endpoint) continue;
    const known = rows.find((each) => each.key === row.key);
    if (known === undefined) rows.push(row);
    else
      known.clusters = [
        ...known.clusters,
        ...row.clusters.filter((cluster) => !known.clusters.includes(cluster)),
      ];
  }
  return rows;
}

export function isReport(row: BindingRow): boolean {
  return row.target.type === "endpoint" && row.target.coordinator;
}

export function bindingEndpoints(state: DeviceState): DeviceEndpoint[] {
  return state.endpoints.filter(
    (endpoint) =>
      endpoint.bindings.length > 0 || endpoint.output_clusters.some(isBindable),
  );
}

export function controlCount(state: DeviceState): number {
  return state.endpoints.flatMap(rowsOf).filter((row) => !isReport(row)).length;
}

export type Target =
  | { kind: "coordinator" }
  | {
      kind: "device";
      ieee: string;
      number: number;
      device: Entity | undefined;
      endpoint: DeviceEndpoint | undefined;
    }
  | { kind: "group"; id: number; group: Entity | undefined };

export function devicesByAddress(
  devices: readonly Entity[],
): Map<string, Entity> {
  const found = new Map<string, Entity>();
  for (const device of devices) {
    const address = stateOf<DeviceState>(device)?.info.ieee_address;
    if (address !== undefined) found.set(address, device);
  }
  return found;
}

export function groupsById(groups: readonly Entity[]): Map<number, Entity> {
  const found = new Map<number, Entity>();
  for (const group of groups) {
    const id = stateOf<GroupState>(group)?.group_id;
    if (id !== undefined) found.set(id, group);
  }
  return found;
}

export function targetOf(
  target: BindingTarget,
  devices: ReadonlyMap<string, Entity>,
  groups: ReadonlyMap<number, Entity>,
): Target {
  if (target.type === "group")
    return {
      kind: "group",
      id: target.group_id,
      group: groups.get(target.group_id),
    };
  if (target.coordinator) return { kind: "coordinator" };
  const device = devices.get(target.ieee_address);
  return {
    kind: "device",
    ieee: target.ieee_address,
    number: target.endpoint,
    device,
    endpoint: stateOf<DeviceState>(device)?.endpoints.find(
      (endpoint) => endpoint.endpoint === target.endpoint,
    ),
  };
}

export type UnbindArgs = ZigbeeUnbindArgs & { clusters: string[] };

export function unbindArgs(
  source: Entity,
  row: BindingRow,
  target: Target,
): UnbindArgs | null {
  const from = {
    source: source.id,
    source_endpoint: row.endpoint,
    clusters: row.clusters,
  };
  switch (target.kind) {
    case "coordinator":
      return null;
    case "group":
      return target.group
        ? { ...from, to: target.group.id }
        : { ...from, to_group_id: target.id };
    case "device":
      return target.device
        ? { ...from, to: target.device.id, to_endpoint: target.number }
        : { ...from, to_address: target.ieee, to_endpoint: target.number };
  }
}

export function targetName(target: Target, t: Translate): string {
  switch (target.kind) {
    case "coordinator":
      return t("bindings.coordinator");
    case "device":
      return target.device?.name ?? target.ieee;
    case "group":
      return target.group?.name ?? t("bindings.groupNumber", { id: target.id });
  }
}

export function bindingSummary(
  state: DeviceState,
  devices: ReadonlyMap<string, Entity>,
  groups: ReadonlyMap<number, Entity>,
  t: Translate,
): string {
  const rows = state.endpoints.flatMap(rowsOf);
  const controls = rows.filter((row) => !isReport(row));
  if (controls.length === 0)
    return t(rows.length === 0 ? "bindings.nothing" : "bindings.reportsOnly");
  const names = [
    ...new Set(
      controls.map((row) =>
        targetName(targetOf(row.target, devices, groups), t),
      ),
    ),
  ];
  const named = names.slice(0, TARGETS_NAMED).join(", ");
  const more = names.length - TARGETS_NAMED;
  return [
    t(controls.length === 1 ? "bindings.controlsOne" : "bindings.controls", {
      count: controls.length,
    }),
    more > 0
      ? t("bindings.toMore", { names: named, count: more })
      : t("bindings.to", { names: named }),
  ].join(" · ");
}

export interface UnbindFocus {
  buttons: Map<string, HTMLButtonElement>;
  headings: Map<number, HTMLHeadingElement>;
  leaving(row: BindingRow): void;
}

interface Leaving {
  row: BindingRow;
  rowsBefore: string[];
  focusBack: boolean;
}

function rowKeysOf(state: DeviceState, endpoint: number): string[] {
  const found = state.endpoints.find((each) => each.endpoint === endpoint);
  return found ? rowsOf(found).map((row) => row.key) : [];
}

export function useFocusAfterUnbind(
  state: DeviceState,
  failed: BindingRow | null,
): UnbindFocus {
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const headings = useRef(new Map<number, HTMLHeadingElement>());
  const leaving = useRef<Leaving | null>(null);

  // After each render: the dialog may have closed, the call failed, or the row gone.
  useEffect(() => {
    const unbind = leaving.current;
    if (unbind === null) return;
    const { row } = unbind;

    if (failed?.key === row.key) {
      leaving.current = null;
      return;
    }

    const rowsNow = rowKeysOf(state, row.endpoint);
    if (rowsNow.includes(row.key)) {
      if (unbind.focusBack) buttons.current.get(row.key)?.focus();
      unbind.focusBack = false;
      return;
    }

    leaving.current = null;
    // The focus left with the row's button; if it is elsewhere, the person moved it.
    const focusMoved =
      !unbind.focusBack && document.activeElement !== document.body;
    if (focusMoved) return;
    const at = unbind.rowsBefore.indexOf(row.key);
    const staying = unbind.rowsBefore.filter((key) => rowsNow.includes(key));
    const next = staying[at] ?? staying[at - 1];
    if (next === undefined) headings.current.get(row.endpoint)?.focus();
    else buttons.current.get(next)?.focus();
  });

  return {
    buttons: buttons.current,
    headings: headings.current,
    leaving: (row) => {
      const rowsBefore = rowKeysOf(state, row.endpoint).filter((key) =>
        buttons.current.has(key),
      );
      leaving.current = { row, rowsBefore, focusBack: true };
    },
  };
}
