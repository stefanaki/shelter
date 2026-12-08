import type { Locale } from "@shelter/sdk";
import {
  checkNumber,
  formatSetting,
  isObject,
  isSecret,
  parseNumber,
  partsOf,
  type Problem,
} from "./settings";
import type { Expose } from "./types.gen";

export type Choice = string | number | boolean;

export type Draft =
  | { kind: "typed"; text: string }
  | { kind: "picked"; value: Choice | null }
  | { kind: "group"; parts: Part[] }
  | { kind: "items"; items: Item[] };

export interface Part {
  property: string;
  expose: Expose;
  draft: Draft;
}

export interface Item {
  key: number;
  draft: Draft;
}

export type Read = { ok: true; value: unknown } | { ok: false };

// A PIN as Zigbee2MQTT sends it: a number, so a leading 0 would be lost.
const PIN = /^[1-9]\d*$/;

export function draftOf(expose: Expose, value: unknown, locale: Locale): Draft {
  switch (expose.type) {
    case "numeric":
      return {
        kind: "typed",
        text:
          typeof value === "number"
            ? formatSetting(value, expose, locale)
            : value == null
              ? ""
              : String(value),
      };
    case "text":
      return { kind: "typed", text: value == null ? "" : String(value) };
    case "composite":
      return {
        kind: "group",
        parts: partsOf(expose).map((part) => {
          const property = part.property ?? "";
          return {
            property,
            expose: part,
            draft: draftOf(
              part,
              isObject(value) ? value[property] : null,
              locale,
            ),
          };
        }),
      };
    case "list": {
      const item = expose.item_type;
      if (item == null || !Array.isArray(value))
        return { kind: "items", items: [] };
      return {
        kind: "items",
        items: value.map((each, key) => ({
          key,
          draft: draftOf(item, each, locale),
        })),
      };
    }
    default:
      return {
        kind: "picked",
        value:
          typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean"
            ? value
            : null,
      };
  }
}

export function blankOf(expose: Expose, locale: Locale): Draft {
  switch (expose.type) {
    case "enum":
      return { kind: "picked", value: expose.values?.[0] ?? null };
    case "binary":
      return { kind: "picked", value: expose.value_off ?? null };
    default:
      return draftOf(expose, null, locale);
  }
}

export function partProblem(
  expose: Expose,
  draft: Draft,
  optional: boolean,
): Problem | null {
  if (draft.kind === "typed") {
    if (draft.text.trim() === "")
      return optional || expose.type === "text"
        ? null
        : { key: "settings.required" };
    if (expose.type !== "numeric") return null;
    if (isSecret(expose) && !PIN.test(draft.text.trim()))
      return { key: "settings.pin" };
    const typed = parseNumber(draft.text);
    return typed === null
      ? { key: "settings.number" }
      : checkNumber(expose, typed);
  }
  if (draft.kind !== "picked") return null;
  if (draft.value === null)
    return optional ? null : { key: "settings.required" };
  return takes(expose, draft.value) ? null : { key: "settings.notAChoice" };
}

function takes(expose: Expose, value: Choice): boolean {
  const choices =
    expose.type === "enum"
      ? (expose.values ?? [])
      : [expose.value_on, expose.value_off, expose.value_toggle];
  return choices.some((choice) => choice === value);
}

export function lengthProblem(expose: Expose, count: number): Problem | null {
  const { length_min: min, length_max: max } = expose;
  if (min != null && count < min) return { key: "settings.itemsAtLeast", min };
  if (max != null && count > max) return { key: "settings.itemsAtMost", max };
  return null;
}

export function readDraft(
  expose: Expose,
  draft: Draft,
  optional: boolean,
): Read {
  switch (draft.kind) {
    case "typed": {
      if (partProblem(expose, draft, optional) !== null) return { ok: false };
      const text = draft.text.trim();
      if (expose.type !== "numeric")
        return {
          ok: true,
          value: optional && draft.text === "" ? null : draft.text,
        };
      return { ok: true, value: text === "" ? null : parseNumber(text) };
    }
    case "picked":
      return partProblem(expose, draft, optional) === null
        ? { ok: true, value: draft.value }
        : { ok: false };
    case "group": {
      const value: Record<string, unknown> = {};
      for (const part of draft.parts) {
        // Optional: an empty part reads as null, which clears it, as `check_value` allows.
        const read = readDraft(part.expose, part.draft, true);
        if (!read.ok) return read;
        value[part.property] = read.value;
      }
      return { ok: true, value };
    }
    case "items": {
      const item = expose.item_type;
      if (item == null || lengthProblem(expose, draft.items.length) !== null)
        return { ok: false };
      const value: unknown[] = [];
      for (const each of draft.items) {
        const read = readDraft(item, each.draft, false);
        if (!read.ok) return read;
        value.push(read.value);
      }
      return { ok: true, value };
    }
  }
}
