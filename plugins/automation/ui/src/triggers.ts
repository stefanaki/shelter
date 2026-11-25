// Triggers and conditions as the editor makes them: new ones, the values typed into them, and
// whether one is filled in enough to save.
import type { Entity, JsonValue } from "@shelter/sdk";
import { DAYS, type Condition, type Trigger } from "./automations";
import type { Day, Scalar, StateTrigger } from "./types.gen";

export const TRIGGER_KINDS: Trigger["kind"][] = [
  "time",
  "sun",
  "state",
  "event",
];
export const CONDITION_KINDS: Condition["kind"][] = ["state", "time", "sun"];
export const MAX_TRIGGERS = 10;
export const MAX_CONDITIONS = 10;

const everyDay = () => [...DAYS] as [Day, ...Day[]];

export function newTrigger(kind: Trigger["kind"]): Trigger {
  switch (kind) {
    case "time":
      return { kind, at: "07:30", days: everyDay() };
    case "sun":
      return { kind, event: "sunset", offset: 0, days: everyDay() };
    case "state":
      return { kind, entity: "", field: null };
    case "event":
      return { kind, entity: "", event: "", match: {} };
  }
}

export function newCondition(kind: Condition["kind"]): Condition {
  switch (kind) {
    case "state":
      return { kind, entity: "", field: "", op: "is", value: true };
    case "time":
      return { kind, after: "22:00", before: "06:00", days: everyDay() };
    case "sun":
      return { kind, sun: "down" };
  }
}

/** What was typed into a value field: true or false, a number (with a point or a comma), or
 * text. Empty is null. */
export function parseScalar(text: string): Scalar | null {
  const s = text.trim();
  if (s === "") return null;
  if (s === "true" || s === "false") return s === "true";
  return parseNumber(s) ?? s;
}

/** A number typed with a point or a comma ("4,5" in Greek); null until it is one. */
export function parseNumber(text: string): number | null {
  const s = text.trim().replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

export type Crossing = "changes" | "above" | "below";

export const crossingOf = (tr: StateTrigger): Crossing =>
  tr.above != null ? "above" : tr.below != null ? "below" : "changes";

/** Its line's number; 0 for a trigger without one, as a new line starts. */
export const lineOf = (tr: StateTrigger): number => tr.above ?? tr.below ?? 0;

/** The trigger made to change, rise above or fall below; a line keeps its number. */
export function crossing(tr: StateTrigger, how: Crossing): StateTrigger {
  const { kind, entity, field } = tr;
  const line = lineOf(tr);
  if (how === "changes") return { kind, entity, field, was: null, to: null };
  return how === "above"
    ? { kind, entity, field, above: line }
    : { kind, entity, field, below: line };
}

const MAX_PATHS = 100;

/** The paths in an entity's value to a scalar, or to nothing now (a TV's volume while it is
 * off), with what is there, for "when … changes" and "only if … is". Of a list, only the
 * first item's paths are offered: a path may name any index. */
export function statePaths(entity: Entity | undefined): [string, unknown][] {
  const found: [string, unknown][] = [];
  const walk = (value: unknown, path: string) => {
    if (found.length >= MAX_PATHS) return;
    if (Array.isArray(value)) {
      if (value.length > 0) walk(value[0], `${path}.0`);
    } else if (value !== null && typeof value === "object") {
      for (const [k, v] of Object.entries(value))
        walk(v, path ? `${path}.${k}` : k);
    } else if (path) {
      found.push([path, value]);
    }
  };
  walk(entity?.state?.value ?? {}, "");
  return found;
}

/** The paths in an event's JSON Schema to a field that is not an object, for its `match`.
 * An array is named by its first index, a `$ref` and each member of a union are followed; a
 * map's keys are not offered. */
export function eventPaths(
  schema: Readonly<Record<string, JsonValue>>,
): string[] {
  const defs = schema.$defs;
  const found = new Set<string>();
  const walk = (node: unknown, path: string, depth: number) => {
    if (found.size >= MAX_PATHS || depth > MAX_DEPTH || !isObject(node)) return;
    const ref = node.$ref;
    if (typeof ref === "string" && isObject(defs))
      return walk(defs[ref.slice(ref.lastIndexOf("/") + 1)], path, depth + 1);
    const union = node.anyOf ?? node.oneOf;
    if (Array.isArray(union))
      return union.forEach((member) => walk(member, path, depth + 1));
    if (isObject(node.properties)) {
      for (const [key, inner] of Object.entries(node.properties))
        walk(inner, path ? `${path}.${key}` : key, depth + 1);
    } else if (isObject(node.items)) {
      walk(node.items, `${path}.0`, depth + 1);
    } else if (path && node.type !== "null" && node.type !== "object") {
      found.add(path);
    }
  };
  walk(schema, "", 0);
  return [...found];
}

const MAX_DEPTH = 12;
const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Filled in enough for the hub to take it; the hub checks the rest. */
export function triggerReady(tr: Trigger): boolean {
  switch (tr.kind) {
    case "state":
      return tr.entity !== "";
    case "event":
      return (
        tr.entity !== "" &&
        tr.event !== "" &&
        Object.values(tr.match ?? {}).every((value) => value !== "")
      ); // "" is a cleared value
    default:
      return true;
  }
}

export function conditionReady(c: Condition): boolean {
  switch (c.kind) {
    case "state":
      return c.entity !== "" && c.field !== "" && c.value !== ""; // "" is a cleared value
    case "time":
      return !!c.after || !!c.before || (c.days ?? DAYS).length < DAYS.length;
    case "sun":
      return true;
  }
}
