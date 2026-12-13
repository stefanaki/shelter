import {
  formatAgo,
  stepLabel,
  intlTag,
  operations,
  stateOf,
  type Entity,
  type IssueOut,
  type Locale,
} from "@shelter/sdk";
import type { Translate } from "./i18n";
import type {
  AutomationOperations,
  AutomationState,
  Call,
  Day,
  Delay,
  SavedAutomation,
  StepOperation,
} from "./types.gen";

export const automation = operations<AutomationOperations>();

export const AUTOMATION = "automation.automation";

export type Step = Call | Delay;

interface StepLabelOptions {
  /** Arguments left out of the short summary: ids that say nothing to a person. */
  hide?: readonly string[];
  /** Text arguments shown in quotes, without their key. */
  quote?: readonly string[];
}

/** A step's label in short: without the ids that say nothing to a person (a media item's),
 * and with a search's text in quotes. */
export const STEP_LABEL: StepLabelOptions = {
  hide: ["item", "node", "cursor"],
  quote: ["query"],
};
export const isDelay = (s: Step): s is Delay => "delay" in s;

/** An action as a person reads it: the first clause of its description ("Change a light"),
 * or, for one that is gone for now, the last part of its id ("Ping"). */
export function actionName(
  op: string,
  offered: readonly StepOperation[],
): string {
  const description = offered.find((o) => o.id === op)?.description ?? "";
  const clause = description.split(/[.:;(]|\s[–—-]\s/)[0]!.trim();
  if (clause) return clause;
  const last = op.split(".").at(-1) ?? op;
  return last.charAt(0).toUpperCase() + last.slice(1).replaceAll("_", " ");
}

/** A step's target by name: an entity's, a connection's as the hub names it, else (one gone
 * for now) "Unknown device". Never its id. */
export function targetName(
  target: string,
  op: string,
  offered: readonly StepOperation[],
  entities: Readonly<Record<string, Entity>>,
  t: Translate,
): string {
  const entity = entities[target];
  if (entity) return entity.name;
  for (const o of offered) {
    const name = o.names?.[target];
    if (name && (o.id === op || o.targets.includes(target))) return name;
  }
  return t("auto.unknownDevice");
}

/** A step in a line, in names: "Change a light · Desk lamp · brightness 40". */
export function stepTitle(
  step: Call,
  offered: readonly StepOperation[],
  entities: Readonly<Record<string, Entity>>,
  t: Translate,
): string {
  // An argument naming an entity that is gone for now reads as one, not as its id.
  const named: Record<string, Pick<Entity, "name">> = { ...entities };
  const connections = connectionsOf(entities, offered);
  for (const value of Object.values(step.args))
    if (
      typeof value === "string" &&
      !entities[value] &&
      isGoneEntity(value, connections)
    )
      named[value] = { name: t("auto.unknownDevice") };
  return stepLabel(
    {
      ...step,
      op: actionName(step.op, offered),
      target: targetName(step.target, step.op, offered, entities, t),
    },
    named,
    STEP_LABEL,
  );
}

// An entity id has the hub's `<connection>.<local id>` shape.
const ENTITY_ID = /^([a-z][a-z0-9_]*)\.[a-z0-9_.-]+$/;

/** The ids of the connections the page knows: those of its entities and its operations'
 * connection targets. */
export function connectionsOf(
  entities: Readonly<Record<string, Entity>>,
  offered: readonly StepOperation[],
): ReadonlySet<string> {
  const ids = new Set(Object.values(entities).map((e) => e.connection));
  for (const o of offered)
    for (const id of Object.keys(o.names ?? {})) ids.add(id);
  return ids;
}

/** Whether `value` is the id of an entity of a known connection that is gone for now: its id
 * says nothing to a person. Text that only has its shape (`song.mp3`) is not one. */
export function isGoneEntity(
  value: string,
  connections: ReadonlySet<string>,
): boolean {
  const connection = ENTITY_ID.exec(value)?.[1];
  return connection !== undefined && connections.has(connection);
}

export type Trigger = NonNullable<SavedAutomation["triggers"]>[number];
export type Condition = NonNullable<SavedAutomation["conditions"]>[number];

export interface StepRefusal {
  at: number;
  issues: IssueOut[];
}

export function stepRefusal(issues: readonly IssueOut[]): StepRefusal | null {
  const inArgs = (i: IssueOut) =>
    i.loc[0] === "steps" && typeof i.loc[1] === "number" && i.loc[2] === "args";
  const at = issues.find(inArgs)?.loc[1];
  if (typeof at !== "number") return null;
  return {
    at,
    issues: issues
      .filter((i) => inArgs(i) && i.loc[1] === at)
      .map((i) => ({ ...i, loc: i.loc.slice(3) })),
  };
}

export const DAYS: readonly Day[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
];

export const valueOf = (e: Entity | undefined) => stateOf<AutomationState>(e);

export const isAutomation = (e: Entity) => e.types.includes(AUTOMATION);

export function isScene(e: Entity): boolean {
  const v = valueOf(e);
  return isAutomation(e) && !!v && (v.triggers ?? 0) === 0;
}

export const localId = (entityId: string) =>
  entityId.slice(entityId.indexOf(".") + 1);

export const stepCount = (n: number, t: Translate) =>
  n === 1 ? t("scene.step") : t("scene.steps", { count: n });

export function when(ts: number, locale: Locale, now = Date.now()): string {
  const soon = Math.abs(ts * 1000 - now) < 6 * 86400_000;
  const opts: Intl.DateTimeFormatOptions = soon
    ? { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }
    : { dateStyle: "medium", timeStyle: "short", hour12: false };
  return new Intl.DateTimeFormat(intlTag(locale), opts).format(
    new Date(ts * 1000),
  );
}

export function status(
  v: AutomationState,
  locale: Locale,
  t: Translate,
): string {
  if (v.running) return t("scene.running");
  const next =
    v.enabled !== false && v.next_run
      ? t("auto.next", { when: when(v.next_run, locale) })
      : null;
  const ran = v.last_run
    ? t("auto.last", { when: formatAgo(v.last_run, locale) })
    : t("auto.never");
  return [next, ran].filter(Boolean).join(" · ");
}
