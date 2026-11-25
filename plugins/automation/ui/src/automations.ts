// What the page, its views and the cards share: the typed calls, the entity's value and its
// times in words.
import {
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

/** The entity type of every automation and scene. */
export const AUTOMATION = "automation.automation";

/** A step as saved: an operation call or a wait. */
export type Step = Call | Delay;
export const isDelay = (s: Step): s is Delay => "delay" in s;

export type Trigger = NonNullable<SavedAutomation["triggers"]>[number];
export type Condition = NonNullable<SavedAutomation["conditions"]>[number];

/** A step the hub refused: its place, and its issues with each loc from inside its arguments. */
export interface StepRefusal {
  at: number;
  issues: IssueOut[];
}

/** The first step whose arguments `automation.save` refused (`steps.<n>.args.<param>`). */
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

/** No triggers: it runs only when asked, guests included (D14). */
export function isScene(e: Entity): boolean {
  const v = valueOf(e);
  return isAutomation(e) && !!v && (v.triggers ?? 0) === 0;
}

/** `automation.movie_night` -> `movie_night`, the page's route to it. */
export const localId = (entityId: string) =>
  entityId.slice(entityId.indexOf(".") + 1);

export const stepCount = (n: number, t: Translate) =>
  n === 1 ? t("scene.step") : t("scene.steps", { count: n });

/** "just now", "5 minutes ago", "yesterday", in the UI language. */
export function ago(
  ts: number,
  locale: Locale,
  t: Translate,
  now = Date.now(),
): string {
  const seconds = Math.round(ts - now / 1000);
  const fmt = new Intl.RelativeTimeFormat(intlTag(locale), { numeric: "auto" });
  const abs = Math.abs(seconds);
  if (abs < 60) return t("auto.justNow");
  if (abs < 3600) return fmt.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return fmt.format(Math.round(seconds / 3600), "hour");
  return fmt.format(Math.round(seconds / 86400), "day");
}

/** "Mon 07:30" within the week, else a short date and time. */
export function when(ts: number, locale: Locale, now = Date.now()): string {
  const soon = Math.abs(ts * 1000 - now) < 6 * 86400_000;
  const opts: Intl.DateTimeFormatOptions = soon
    ? { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }
    : { dateStyle: "medium", timeStyle: "short", hour12: false };
  return new Intl.DateTimeFormat(intlTag(locale), opts).format(
    new Date(ts * 1000),
  );
}

/** "next Mon 07:30 · ran 5 minutes ago", or "Running…". */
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
    ? t("auto.last", { when: ago(v.last_run, locale, t) })
    : t("auto.never");
  return [next, ran].filter(Boolean).join(" · ");
}
