// Triggers and conditions as the editor makes them: new ones, the values typed into them, and
// whether one is filled in enough to save.
import type { EntityOut } from "@shelter/sdk";
import { DAYS, type Condition, type Trigger } from "./automations";
import type { Day, Scalar } from "./types.gen";

export const TRIGGER_KINDS: Trigger["kind"][] = ["time", "sun", "state"];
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

/** What was typed into a value field: true or false, a number, or text. Empty is null. */
export function parseScalar(text: string): Scalar | null {
  const s = text.trim();
  if (s === "") return null;
  if (s === "true" || s === "false") return s === "true";
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

/** The fields of an entity's value that hold a scalar, or nothing now (a TV's volume while
 * it is off), for "when … changes" and "only if … is". */
export function stateFields(entity: EntityOut | undefined): string[] {
  const value = entity?.state?.value ?? {};
  return Object.entries(value)
    .filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v))
    .map(([k]) => k);
}

/** Filled in enough for the hub to take it; the hub checks the rest. */
export function triggerReady(tr: Trigger): boolean {
  return tr.kind !== "state" || tr.entity !== "";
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
