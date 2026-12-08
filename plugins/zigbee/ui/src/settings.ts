import { intlTag, plainText, type Locale } from "@shelter/sdk";
import { choiceName, readable } from "./parts";
import type { Translate } from "./i18n";
import type { DeviceState, Expose } from "./types.gen";

// The access bits of an expose (`exposes.py`).
const PUBLISHED = 0b001;
const SETTABLE = 0b010;
// The detail's Maintenance has it as an action.
const IDENTIFY = "identify";
// A bounded range of up to this many steps is a slider; a longer one an input with a stepper.
const SLIDER_STEPS = 100;
// More choices than this are a select; fewer a row of them.
export const CHOICES_UP_TO = 4;
const KINDS = new Set([
  "numeric",
  "binary",
  "enum",
  "text",
  "composite",
  "list",
]);
// Zigbee2MQTT's lock takes a user's PIN code as a number, in its `pin_code` composite.
const SECRET = "pin_code";
const DECIMAL = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

export type SectionId =
  "settings" | "controls" | "options" | "readings" | "diagnostics";
export const SECTIONS: readonly SectionId[] = [
  "settings",
  "controls",
  "options",
  "readings",
  "diagnostics",
];

export interface Setting {
  list: "config" | "values" | "options";
  index: number;
  property: string;
  expose: Expose;
  value: unknown;
  settable: boolean;
}

export function isOption(setting: Setting): boolean {
  return setting.list === "options";
}

export function settingsOf(v: DeviceState): Record<SectionId, Setting[]> {
  const sections: Record<SectionId, Setting[]> = {
    settings: [],
    controls: [],
    options: [],
    readings: [],
    diagnostics: [],
  };
  for (const list of ["config", "values"] as const)
    v[list].forEach(({ expose, value }, index) => {
      const property = expose.property;
      if (!property || property === IDENTIFY || !KINDS.has(expose.type)) return;
      const settable =
        ((expose.access ?? 0) & SETTABLE) !== 0 &&
        v.writable.includes(property) &&
        canEdit(expose);
      // A value the device neither reports nor takes has nothing to show.
      if (!settable && ((expose.access ?? 0) & PUBLISHED) === 0) return;
      const setting = {
        list,
        index,
        property,
        expose,
        value,
        settable,
      };
      if (list === "config") sections.settings.push(setting);
      else if (settable) sections.controls.push(setting);
      else if (expose.category === "diagnostic")
        sections.diagnostics.push(setting);
      else sections.readings.push(setting);
    });
  v.options.forEach(({ expose, value }, index) => {
    const property = expose.property;
    // Zigbee2MQTT only takes an option: one the form cannot draw has nothing to show.
    if (!property || !KINDS.has(expose.type) || !canEdit(expose)) return;
    sections.options.push({
      list: "options",
      index,
      property,
      expose,
      value,
      settable: true,
    });
  });
  return sections;
}

function canEdit(expose: Expose): boolean {
  switch (expose.type) {
    case "numeric":
    case "text":
      return true;
    case "enum":
      return (expose.values ?? []).length > 0;
    case "binary":
      // A switch needs both values to send.
      return expose.value_on != null && expose.value_off != null;
    case "composite": {
      const parts = partsOf(expose);
      return parts.length > 0 && parts.every(canEdit);
    }
    case "list":
      return expose.item_type != null && canEdit(expose.item_type);
    default:
      return false;
  }
}

export function partsOf(expose: Expose): Expose[] {
  return (expose.features ?? []).filter((feature) => !!feature.property);
}

export function isSecret(expose: Expose): boolean {
  return (
    expose.property === SECRET &&
    (expose.type === "numeric" || expose.type === "text")
  );
}

export function nameOf(expose: Expose): string {
  return (
    expose.label ?? readable(expose.property ?? expose.name ?? expose.type)
  );
}

export function descriptionOf(expose: Expose): string | null {
  return expose.description ? plainText(expose.description) : null;
}

export type Problem =
  | {
      key:
        | "settings.number"
        | "settings.outOfRange"
        | "settings.required"
        | "settings.pin"
        | "settings.notAChoice";
    }
  | { key: "settings.itemsAtLeast"; min: number }
  | { key: "settings.itemsAtMost"; max: number };

export function problemText(
  problem: Problem,
  limits: string | null,
  t: Translate,
): string {
  switch (problem.key) {
    case "settings.itemsAtLeast":
      return t(problem.key, { min: problem.min });
    case "settings.itemsAtMost":
      return t(problem.key, { max: problem.max });
    case "settings.outOfRange":
      return t(problem.key, { range: limits ?? "" });
    default:
      return t(problem.key);
  }
}

export function checkNumber(expose: Expose, value: number): Problem | null {
  // A preset is a named value outside the range: 65535 is "previous" for color_temp_startup.
  if ((expose.presets ?? []).some((preset) => preset.value === value))
    return null;
  const { value_min: min, value_max: max } = expose;
  if ((min != null && value < min) || (max != null && value > max))
    return { key: "settings.outOfRange" };
  return null;
}

export function parseNumber(text: string): number | null {
  const trimmed = text.trim().replace(",", ".");
  if (!DECIMAL.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export function numericControl(expose: Expose): "slider" | "stepper" {
  const { value_min: min, value_max: max } = expose;
  if (min == null || max == null) return "stepper";
  return (max - min) / stepOf(expose) <= SLIDER_STEPS ? "slider" : "stepper";
}

export function stepOf(expose: Expose): number {
  return expose.value_step != null && expose.value_step > 0
    ? expose.value_step
    : 1;
}

function decimalsOf(n: number): number {
  const [, fraction = ""] = String(n).split(".");
  return fraction.length;
}

export function stepped(expose: Expose, value: number, by: 1 | -1): number {
  return onGrid(expose, stepsFromStart(expose, value) + by);
}

export function nearestStep(expose: Expose, value: number): number {
  return onGrid(expose, stepsFromStart(expose, value));
}

function stepsFromStart(expose: Expose, value: number): number {
  return Math.round((value - (expose.value_min ?? 0)) / stepOf(expose));
}

function onGrid(expose: Expose, steps: number): number {
  const step = stepOf(expose);
  const origin = expose.value_min ?? 0;
  let value = Number((origin + steps * step).toFixed(decimalsOf(step)));
  if (expose.value_min != null) value = Math.max(expose.value_min, value);
  if (expose.value_max != null) value = Math.min(expose.value_max, value);
  return value;
}

export function formatSetting(
  value: number,
  expose: Expose,
  locale: Locale,
): string {
  // The step's precision, or the value's where the device reports one finer.
  const digits = Math.max(
    expose.value_step != null ? decimalsOf(expose.value_step) : 0,
    decimalsOf(value),
  );
  return new Intl.NumberFormat(intlTag(locale), {
    maximumFractionDigits: Math.min(digits, 6),
    // As it is typed: "3600", not "3,600".
    useGrouping: false,
  }).format(value);
}

export function limitsOf(
  expose: Expose,
  locale: Locale,
  t: Translate,
): string | null {
  if (expose.type === "list") return lengthOf(expose, t);
  if (expose.type !== "numeric") return null;
  const format = (n: number) => formatSetting(n, expose, locale);
  const unit = expose.unit ? ` ${expose.unit}` : "";
  const { value_min: min, value_max: max, value_step: step } = expose;
  const range =
    min != null && max != null
      ? t("settings.between", { min: format(min), max: format(max), unit })
      : min != null
        ? t("settings.atLeast", { min: format(min), unit })
        : max != null
          ? t("settings.atMost", { max: format(max), unit })
          : null;
  const steps =
    step != null && step !== 1
      ? t("settings.steps", { step: format(step) })
      : null;
  const parts = [range, steps].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function lengthOf(expose: Expose, t: Translate): string | null {
  const { length_min: min, length_max: max } = expose;
  // Zigbee2MQTT gives 0 for a list that may be empty.
  if (min != null && min > 0 && max != null)
    return t("settings.itemsBetween", { min, max });
  if (min != null && min > 0) return t("settings.itemsAtLeast", { min });
  if (max != null) return t("settings.itemsAtMost", { max });
  return null;
}

export function choiceText(value: string | number, t: Translate): string {
  if (typeof value === "number") return String(value);
  const word = value === value.toUpperCase() ? value.toLowerCase() : value;
  return choiceName("setting", word, t);
}

export function pickedText(
  value: string | number | boolean,
  t: Translate,
): string {
  if (typeof value === "boolean") return choiceText(value ? "ON" : "OFF", t);
  return choiceText(value, t);
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
