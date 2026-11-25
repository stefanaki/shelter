// An automation's triggers and conditions in a line, in the UI language.
import { intlTag, useHost, useLocale, type Locale } from "@shelter/sdk";
import { useMemo } from "react";
import { DAYS, type Condition, type Trigger } from "./automations";
import { useT, type Translate } from "./i18n";
import { useDefinition } from "./draft";
import type { Day, SavedAutomation, Scalar } from "./types.gen";

const WEEKDAYS = DAYS.slice(0, 5).join();
const WEEKENDS = DAYS.slice(5).join();

/** Entity names by id; an id without one is shown as is. */
type Names = Record<string, string>;

export const showScalar = (v: Scalar | null | undefined): string =>
  v == null ? "" : String(v);

/** A value in a sentence: a number as the UI language writes it (4,5 in Greek). */
const showValue = (v: Scalar | null | undefined, locale: Locale): string =>
  typeof v === "number"
    ? new Intl.NumberFormat(intlTag(locale), {
        maximumFractionDigits: 20,
        useGrouping: false,
      }).format(v)
    : showScalar(v);

/** Monday, … in the UI language (1 Jan 2024 was a Monday). */
export function dayName(
  day: Day,
  locale: Locale,
  width: "narrow" | "short" | "long" = "short",
): string {
  const date = new Date(2024, 0, 1 + DAYS.indexOf(day));
  return new Intl.DateTimeFormat(intlTag(locale), { weekday: width }).format(
    date,
  );
}

export function daysLabel(
  days: readonly Day[] | undefined,
  t: Translate,
  locale: Locale,
): string {
  const set = new Set(days ?? DAYS);
  const ordered = DAYS.filter((d) => set.has(d));
  if (ordered.length === DAYS.length) return t("auto.everyDay");
  if (ordered.join() === WEEKDAYS) return t("auto.weekdays");
  if (ordered.join() === WEEKENDS) return t("auto.weekends");
  return ordered.map((d) => dayName(d, locale)).join(", ");
}

const nameOf = (id: string, names: Names) => names[id] ?? id;

// Sentence case, in Greek too: toLocaleUpperCase("el") would drop the accent.
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Weekdays at 07:30", "Every day, 10 min before sunset", "When TV · on changes to false",
 * "When Home · rain_peak_mm rises above 4", "When Hall button sends hue.pressed with times 2". */
export const describeTrigger = (
  trigger: Trigger,
  t: Translate,
  locale: Locale,
  names: Names,
) => capital(triggerPhrase(trigger, t, locale, names));

function triggerPhrase(
  trigger: Trigger,
  t: Translate,
  locale: Locale,
  names: Names,
): string {
  switch (trigger.kind) {
    case "time":
      return t("auto.sum.time", {
        days: daysLabel(trigger.days, t, locale),
        at: trigger.at,
      });
    case "sun": {
      const event = t(`auto.sum.${trigger.event}`);
      const days = daysLabel(trigger.days, t, locale);
      const offset = trigger.offset ?? 0;
      if (!offset) return t("auto.sum.sun", { days, event });
      const key = offset < 0 ? "auto.sum.sunBefore" : "auto.sum.sunAfter";
      return t(key, { days, event, minutes: Math.abs(offset) });
    }
    case "state": {
      const name = nameOf(trigger.entity, names);
      const what = trigger.field ? `${name} · ${trigger.field}` : name;
      if (trigger.above != null)
        return t("auto.sum.above", {
          what,
          value: showValue(trigger.above, locale),
        });
      if (trigger.below != null)
        return t("auto.sum.below", {
          what,
          value: showValue(trigger.below, locale),
        });
      const was =
        trigger.was != null
          ? t("auto.sum.from", { value: showValue(trigger.was, locale) })
          : "";
      const to =
        trigger.to != null
          ? t("auto.sum.to", { value: showValue(trigger.to, locale) })
          : "";
      return t("auto.sum.state", { what, change: was + to });
    }
    case "event": {
      const fields = Object.entries(trigger.match ?? {}).map(
        ([path, value]) => `${path} ${showValue(value, locale)}`,
      );
      const match =
        fields.length > 0
          ? t("auto.sum.match", { fields: fields.join(", ") })
          : "";
      return t("auto.sum.event", {
        what: nameOf(trigger.entity, names),
        event: trigger.event,
        match,
      });
    }
  }
}

function conditionPhrase(
  c: Condition,
  t: Translate,
  locale: Locale,
  names: Names,
): string {
  switch (c.kind) {
    case "state":
      return `${nameOf(c.entity, names)} · ${c.field} ${t(`auto.op.${c.op ?? "is"}`)} ${showValue(c.value, locale)}`;
    case "time": {
      const span =
        c.after && c.before
          ? `${c.after}–${c.before}`
          : c.after
            ? t("auto.sum.after", { at: c.after })
            : c.before
              ? t("auto.sum.before", { at: c.before })
              : "";
      const days =
        c.days && c.days.length < DAYS.length
          ? daysLabel(c.days, t, locale)
          : "";
      return [span, days].filter(Boolean).join(", ");
    }
    case "sun":
      return c.sun === "up" ? t("auto.sunUp") : t("auto.sunDown");
  }
}

/** When it runs and only if what: "Weekdays at 07:30 or at sunset, only if night". Empty for a
 * scene, which runs only when asked. */
export function describeAutomation(
  a: Pick<SavedAutomation, "triggers" | "conditions">,
  t: Translate,
  locale: Locale,
  names: Names,
): string {
  const triggers = a.triggers ?? [];
  if (triggers.length === 0) return "";
  const tag = intlTag(locale);
  const when = new Intl.ListFormat(tag, { type: "disjunction" }).format(
    triggers.map((x) => triggerPhrase(x, t, locale, names)),
  );
  const only = (a.conditions ?? []).map((c) =>
    conditionPhrase(c, t, locale, names),
  );
  if (only.length === 0) return capital(when);
  const conditions = new Intl.ListFormat(tag, { type: "conjunction" }).format(
    only,
  );
  return capital(`${when}, ${t("auto.sum.onlyIf", { conditions })}`);
}

/** `describeAutomation` for one as saved, kept while only other entities change. */
export function useDescription(a: SavedAutomation | null): string | null {
  const t = useT();
  const locale = useLocale();
  const ids = a ? referenced(a) : [];
  // One string, so a change elsewhere in the home does not draw it again.
  const joined = useHost((s) =>
    ids.map((id) => s.entities[id]?.name ?? id).join("\n"),
  );
  return useMemo(() => {
    if (!a) return null;
    const shown = joined.split("\n");
    const names = Object.fromEntries(
      referenced(a).map((id, i) => [id, shown[i] ?? id]),
    );
    return describeAutomation(a, t, locale, names);
  }, [a, joined, t, locale]);
}

const referenced = (a: SavedAutomation): string[] =>
  [...(a.triggers ?? []), ...(a.conditions ?? [])].flatMap((x) =>
    x.kind === "state" || x.kind === "event" ? [x.entity] : [],
  );

/** When it runs, in the UI language from its definition; the hub's English summary until
 * that arrives (or if it cannot). A save changes the summary, so it loads again. */
export function useSummary(id: string, summary: string | null): string | null {
  const { definition } = useDefinition(id, summary);
  return useDescription(definition) ?? summary;
}
