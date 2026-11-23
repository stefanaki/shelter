// A pydantic JSON Schema read into field specs: what each field is, its rules and its
// children. The form's values, its zod schema and its inputs are all built from these.
import type { JsonValue } from "../../api.gen";

export type JsonSchema = { readonly [key: string]: unknown };

/** How a field is edited. `list` is a list of plain values, one per line; `objects` a list
 * of nested objects; `json` anything else (maps, unions), as JSON text. */
export type FieldKind =
  | "text"
  | "number"
  | "integer"
  | "boolean"
  | "select"
  | "secret"
  | "list"
  | "object"
  | "objects"
  | "json";

/** A plain value's kind: a `list` field's items. */
export type ItemKind = "text" | "number" | "integer";

export interface Suggestion {
  value: string;
  label: string;
}

export interface FieldRules {
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
}

export interface FieldSpec {
  name: string;
  label: string;
  description: string;
  kind: FieldKind;
  required: boolean;
  /** `X | None`: an empty input sends nothing. */
  nullable: boolean;
  /** A `select` field's choices. */
  options: readonly string[];
  /** Values found when the form is shown (the cameras plugged in now); free text stays. */
  suggestions: readonly Suggestion[];
  /** The schema's default; undefined when it has none. */
  default: JsonValue | undefined;
  rules: FieldRules;
  /** A `list` field's item kind. */
  item: ItemKind;
  /** An `object` field's fields, or each item's in an `objects` field. */
  fields: readonly FieldSpec[];
}

const isObj = (v: unknown): v is JsonSchema => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const num = (v: unknown) => (typeof v === "number" ? v : undefined);

/** Follows a local `$ref` (`#/$defs/Name`) to its definition. */
function deref(prop: JsonSchema, root: JsonSchema): JsonSchema {
  const ref = str(prop.$ref);
  if (!ref?.startsWith("#/")) return prop;
  let target: unknown = root;
  for (const part of ref.slice(2).split("/")) target = isObj(target) ? target[part] : undefined;
  if (!isObj(target)) return prop;
  const { $ref: _ref, ...rest } = prop;
  return { ...target, ...rest };
}

/** `X | None` is `anyOf: [X, {type: null}]`: the X part, and whether null is allowed. */
function unwrap(prop: JsonSchema, root: JsonSchema): [JsonSchema, boolean] {
  const any = prop.anyOf;
  if (!Array.isArray(any)) return [deref(prop, root), false];
  const variants = any.filter(isObj);
  const real = variants.filter((v) => v.type !== "null");
  const nullable = real.length < variants.length;
  if (real.length !== 1) return [prop, nullable];
  const { anyOf: _any, ...outer } = prop;
  return [{ ...deref(real[0]!, root), ...outer }, nullable];
}

function itemKind(type: unknown): ItemKind | null {
  if (type === "string") return "text";
  if (type === "integer" || type === "number") return type;
  return null;
}

function kindOf(prop: JsonSchema, root: JsonSchema): { kind: FieldKind; item: ItemKind; fields: FieldSpec[] } {
  const plain = { item: "text" as const, fields: [] };
  // Every `Secret[...]` the plugins have is a string; another type keeps its own input.
  if (prop.writeOnly === true && prop.type === "string") return { kind: "secret", ...plain };
  if (Array.isArray(prop.enum) && prop.enum.every((v) => typeof v === "string")) return { kind: "select", ...plain };
  switch (prop.type) {
    case "string":
      return { kind: "text", ...plain };
    case "integer":
    case "number":
    case "boolean":
      return { kind: prop.type, ...plain };
    case "object":
      return isObj(prop.properties) ? { kind: "object", item: "text", fields: readFields(prop, root) } : { kind: "json", ...plain };
    case "array": {
      const items = isObj(prop.items) ? unwrap(prop.items, root)[0] : {};
      if (items.type === "object" && isObj(items.properties)) {
        return { kind: "objects", item: "text", fields: readFields(items, root) };
      }
      const item = Array.isArray(items.enum) ? null : itemKind(items.type);
      return item ? { kind: "list", item, fields: [] } : { kind: "json", ...plain };
    }
    default:
      return { kind: "json", ...plain };
  }
}

function suggestionsOf(prop: JsonSchema): Suggestion[] {
  if (!Array.isArray(prop.suggestions)) return [];
  return prop.suggestions.filter(isObj).flatMap((s) => {
    const value = str(s.value);
    return value === undefined ? [] : [{ value, label: str(s.label) ?? value }];
  });
}

function rulesOf(prop: JsonSchema): FieldRules {
  const rules: FieldRules = {};
  for (const key of ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "minItems", "maxItems"] as const) {
    const value = num(prop[key]);
    if (value !== undefined) rules[key] = value;
  }
  const pattern = str(prop.pattern);
  if (pattern !== undefined) rules.pattern = pattern;
  return rules;
}

function readFields(schema: JsonSchema, root: JsonSchema): FieldSpec[] {
  const props = isObj(schema.properties) ? schema.properties : {};
  const required = new Set(Array.isArray(schema.required) ? schema.required.filter((r) => typeof r === "string") : []);
  return Object.entries(props).map(([name, raw]) => {
    const [prop, nullable] = unwrap(isObj(raw) ? raw : {}, root);
    const { kind, item, fields } = kindOf(prop, root);
    return {
      name,
      label: str(prop.title) ?? name,
      description: str(prop.description) ?? "",
      kind,
      required: required.has(name),
      nullable,
      options: kind === "select" ? (prop.enum as string[]) : [],
      suggestions: suggestionsOf(prop),
      default: "default" in prop ? (prop.default as JsonValue) : undefined,
      rules: rulesOf(prop),
      item,
      fields,
    };
  });
}

/** The fields of an object schema, in the schema's order. */
export function schemaFields(schema: JsonSchema): FieldSpec[] {
  return readFields(schema, schema);
}
