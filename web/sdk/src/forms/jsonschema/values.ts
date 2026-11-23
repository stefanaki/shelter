// A form's values: what its inputs hold for a stored value, the zod schema that checks
// them and turns them back into JSON, and the settings a save sends.
import { z } from "zod";
import type { JsonValue } from "../../api.gen";
import type { Translate, Vars } from "../../i18n";
import type { FieldSpec } from "./spec";

/** What an input holds: text, a switch, a nested object's inputs, or a list of them. */
export type InputValue = string | boolean | InputValues | InputValues[];
export interface InputValues {
  [name: string]: InputValue;
}

export type Values = Record<string, JsonValue>;

export type FormMessage =
  | "form.required"
  | "form.number"
  | "form.integer"
  | "form.min"
  | "form.max"
  | "form.minLength"
  | "form.maxLength"
  | "form.pattern"
  | "form.option"
  | "form.json"
  | "form.minItems"
  | "form.maxItems";

export interface FormError {
  key: FormMessage;
  vars?: Vars;
}

export type Parsed = { ok: true; value: JsonValue | undefined } | { ok: false; error: FormError };

const isRecord = (v: unknown): v is Record<string, JsonValue> => typeof v === "object" && v !== null && !Array.isArray(v);
const fail = (key: FormMessage, vars?: Vars): Parsed => ({ ok: false, error: vars ? { key, vars } : { key } });

/** A field's value as text. Secrets never come back, so theirs is always empty; nested
 * values are JSON. */
export function inputText(spec: FieldSpec, value: JsonValue | undefined): string {
  if (spec.kind === "secret" || value === undefined || value === null) return "";
  if (spec.kind === "list" && Array.isArray(value)) return value.map((v) => String(v)).join("\n");
  if (spec.kind === "json" || spec.kind === "object" || spec.kind === "objects" || typeof value === "object") {
    return JSON.stringify(value, null, 2);
  }
  return String(value);
}

function parseNumber(spec: FieldSpec, text: string, integer: boolean): Parsed {
  const n = Number(text);
  if (!Number.isFinite(n)) return fail("form.number");
  if (integer && !Number.isInteger(n)) return fail("form.integer");
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum } = spec.rules;
  if (minimum !== undefined && n < minimum) return fail("form.min", { min: minimum });
  if (maximum !== undefined && n > maximum) return fail("form.max", { max: maximum });
  if (exclusiveMinimum !== undefined && n <= exclusiveMinimum) return fail("form.min", { min: exclusiveMinimum });
  if (exclusiveMaximum !== undefined && n >= exclusiveMaximum) return fail("form.max", { max: exclusiveMaximum });
  return { ok: true, value: n };
}

function matches(pattern: string, text: string): boolean {
  try {
    return new RegExp(pattern, "u").test(text);
  } catch {
    return true; // a Python-only pattern: the hub checks it
  }
}

function parseString(spec: FieldSpec, text: string): Parsed {
  const { minLength, maxLength, pattern } = spec.rules;
  if (minLength !== undefined && text.length < minLength) return fail("form.minLength", { min: minLength });
  if (maxLength !== undefined && text.length > maxLength) return fail("form.maxLength", { max: maxLength });
  if (pattern !== undefined && !matches(pattern, text)) return fail("form.pattern");
  return { ok: true, value: text };
}

function parseList(spec: FieldSpec, text: string): Parsed {
  const items: JsonValue[] = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    if (spec.item === "text") {
      items.push(line);
      continue;
    }
    const n = parseNumber({ ...spec, rules: {} }, line, spec.item === "integer");
    if (!n.ok) return n;
    items.push(n.value as number);
  }
  return checkCount(spec, items);
}

function checkCount(spec: FieldSpec, items: JsonValue[]): Parsed {
  const { minItems, maxItems } = spec.rules;
  if (minItems !== undefined && items.length < minItems) return fail("form.minItems", { min: minItems });
  if (maxItems !== undefined && items.length > maxItems) return fail("form.maxItems", { max: maxItems });
  // Empty means the default, unless the default has items: then empty is a choice.
  const keepsDefault = !(Array.isArray(spec.default) && spec.default.length > 0);
  return { ok: true, value: items.length === 0 && !spec.required && keepsDefault ? undefined : items };
}

/**
 * What typed text means for a field: its value, undefined when empty (left out, so the
 * default or the stored secret holds), or an error. A boolean reads "true" or "false";
 * nested values read as JSON.
 */
export function parseText(spec: FieldSpec, raw: string, opts: { secretSet?: boolean } = {}): Parsed {
  const text = spec.kind === "secret" || spec.kind === "json" ? raw : raw.trim();
  if (text.trim() === "") {
    if (spec.kind === "list") return checkCount(spec, []);
    const kept = spec.kind === "secret" && opts.secretSet;
    return spec.required && !kept ? fail("form.required") : { ok: true, value: undefined };
  }
  switch (spec.kind) {
    case "boolean":
      return { ok: true, value: text === "true" };
    case "integer":
    case "number":
      return parseNumber(spec, text, spec.kind === "integer");
    case "select":
      return spec.options.includes(text) ? { ok: true, value: text } : fail("form.option");
    case "text":
    case "secret":
      return parseString(spec, text);
    case "list":
      return parseList(spec, text);
    default:
      try {
        return { ok: true, value: JSON.parse(text) as JsonValue };
      } catch {
        return fail("form.json");
      }
  }
}

/** The inputs for a stored value; a value not stored shows the schema's default. */
export function toInput(spec: FieldSpec, value: JsonValue | undefined): InputValue {
  const v = value === undefined ? spec.default : value;
  switch (spec.kind) {
    case "boolean":
      // `bool | None` has three states: unset, true and false, so it is text.
      return spec.nullable ? inputText(spec, v) : v === true;
    case "object":
      return toInputs(spec.fields, isRecord(v) ? v : {});
    case "objects":
      return Array.isArray(v) ? v.map((item) => toInputs(spec.fields, isRecord(item) ? item : {})) : [];
    default:
      return inputText(spec, v);
  }
}

export function toInputs(fields: readonly FieldSpec[], values: Readonly<Record<string, JsonValue | undefined>>): InputValues {
  return Object.fromEntries(fields.map((f) => [f.name, toInput(f, values[f.name])]));
}

type Out = JsonValue | undefined;

function withoutEmpty(values: Record<string, Out>): Values {
  return Object.fromEntries(Object.entries(values).filter((e): e is [string, JsonValue] => e[1] !== undefined));
}

function fieldSchema(spec: FieldSpec, t: Translate<FormMessage>, secretSet: boolean): z.ZodType<Out> {
  const issue = (ctx: z.RefinementCtx, error: FormError) => ctx.addIssue({ code: "custom", message: t(error.key, error.vars) });
  switch (spec.kind) {
    case "boolean":
      if (!spec.nullable) return z.boolean();
      break;
    case "object":
      return objectSchema(spec.fields, t).transform((v) => (Object.keys(v).length || spec.required ? v : undefined));
    case "objects":
      return z.array(objectSchema(spec.fields, t)).transform((items, ctx) => {
        const checked = checkCount(spec, items);
        if (checked.ok) return checked.value;
        issue(ctx, checked.error);
        return z.NEVER;
      });
  }
  return z.string().transform((text, ctx) => {
    const parsed = parseText(spec, text, { secretSet });
    if (parsed.ok) return parsed.value;
    issue(ctx, parsed.error);
    return z.NEVER;
  });
}

function objectSchema(fields: readonly FieldSpec[], t: Translate<FormMessage>, secretsSet: readonly string[] = []) {
  const shape = Object.fromEntries(fields.map((f) => [f.name, fieldSchema(f, t, secretsSet.includes(f.name))]));
  return z.object(shape).transform((v) => withoutEmpty(v as Record<string, Out>));
}

/** The zod schema of a form: it checks the inputs and gives the values they mean, with
 * empty fields left out. A required secret that is stored may stay empty. */
export function formSchema(fields: readonly FieldSpec[], t: Translate<FormMessage>, secretsSet: readonly string[] = []): z.ZodType<Values, InputValues> {
  return objectSchema(fields, t, secretsSet) as unknown as z.ZodType<Values, InputValues>;
}

/** The top-level fields whose inputs differ from what the form started with. */
export function changedFields(fields: readonly FieldSpec[], now: InputValues, initial: InputValues): Set<string> {
  return new Set(fields.filter((f) => JSON.stringify(now[f.name]) !== JSON.stringify(initial[f.name])).map((f) => f.name));
}

/**
 * The settings a save sends. The hub replaces a connection's settings, so the stored
 * values go back as stored, with only the changed fields replaced; a changed field left
 * empty is dropped, so its default holds. A secret goes only when typed; left out, the hub
 * keeps it. A default the person did not touch is not sent, and a stored key the schema
 * lacks is dropped (the plugin no longer takes it).
 */
export function settingsToSend(
  fields: readonly FieldSpec[],
  stored: Readonly<Record<string, JsonValue | undefined>>,
  values: Values,
  changed: ReadonlySet<string>,
): Values {
  const out: Values = {};
  for (const f of fields) {
    const value = f.kind === "secret" || changed.has(f.name) ? values[f.name] : stored[f.name];
    if (value !== undefined) out[f.name] = value;
  }
  return out;
}
