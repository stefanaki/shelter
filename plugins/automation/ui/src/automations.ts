import {
  formatAgo,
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
