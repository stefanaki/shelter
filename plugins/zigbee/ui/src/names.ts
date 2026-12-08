import { type Entity, stateOf } from "@shelter/sdk";
import type { MessageKey, Translate } from "./i18n";
import type { DeviceState, GroupState } from "./types.gen";

const MAX_NAME = 100;

type NameProblem =
  "empty" | "long" | "slash" | "number" | "wildcard" | "control" | "taken";

const NAME_PROBLEM: Record<NameProblem, MessageKey> = {
  empty: "rename.empty",
  long: "rename.tooLong",
  slash: "rename.slash",
  number: "rename.number",
  wildcard: "rename.wildcard",
  control: "rename.control",
  taken: "rename.taken",
};

// Zigbee2MQTT reads a topic that ends with / and a number as a device's endpoint.
const ENDS_WITH_NUMBER = /\/[0-9]*$/;
const DELETE = 0x7f;
// Zigbee2MQTT finds the coordinator by this name, whatever its case, before any device or group.
const COORDINATOR = "coordinator";

function hasControl(name: string): boolean {
  return [...name].some((c) => {
    const code = c.codePointAt(0)!;
    return code < 0x20 || code === DELETE;
  });
}

export function nameProblem(
  name: string,
  taken: ReadonlySet<string>,
): NameProblem | null {
  const length = [...name].length;
  if (length === 0) return "empty";
  if (length > MAX_NAME) return "long";
  if (name.startsWith("/") || name.endsWith("/")) return "slash";
  if (hasControl(name)) return "control";
  if (ENDS_WITH_NUMBER.test(name)) return "number";
  if (name.includes("+") || name.includes("#")) return "wildcard";
  if (taken.has(name) || name.toLowerCase() === COORDINATOR) return "taken";
  return null;
}

export function nameProblemWords(problem: NameProblem, t: Translate): string {
  return t(NAME_PROBLEM[problem], { max: MAX_NAME });
}

export function namesTaken(
  groups: readonly Entity[],
  devices: readonly Entity[],
  coordinator: string | null,
): Set<string> {
  return new Set([
    ...(coordinator === null ? [] : [coordinator]),
    ...devices.map((device) => device.name),
    ...devices.flatMap((device) => {
      const address = stateOf<DeviceState>(device)?.info.ieee_address;
      return address === undefined ? [] : [address];
    }),
    ...groups.map((group) => group.name),
    ...groupIdsTaken(groups).map(String),
  ]);
}

export const MIN_GROUP_ID = 1;
export const MAX_GROUP_ID = 0xfff7;

export function groupIdsTaken(groups: readonly Entity[]): number[] {
  return groups.flatMap((group) => {
    const id = stateOf<GroupState>(group)?.group_id;
    return id == null ? [] : [id];
  });
}

export function nextGroupId(taken: readonly number[]): number {
  let id = MIN_GROUP_ID;
  while (taken.includes(id)) id += 1;
  return id;
}

export type IdProblem = "format" | "range" | "taken";

export function readGroupId(
  typed: string,
  taken: readonly number[],
): { ok: true; id: number | null } | { ok: false; problem: IdProblem } {
  const text = typed.trim();
  if (text === "") return { ok: true, id: null };
  if (!/^\d+$/.test(text)) return { ok: false, problem: "format" };
  const id = Number(text);
  if (id < MIN_GROUP_ID || id > MAX_GROUP_ID)
    return { ok: false, problem: "range" };
  if (taken.includes(id)) return { ok: false, problem: "taken" };
  return { ok: true, id };
}
