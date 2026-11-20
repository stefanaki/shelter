// Forms from a JSON Schema (pydantic): a connection's setup, a step's arguments. Plain
// fields get plain inputs; lists, maps and nested settings are edited as JSON.

type Schema = Record<string, unknown>;

export type FieldKind = "text" | "number" | "integer" | "boolean" | "select" | "secret" | "json";

export interface SetupField {
  name: string;
  label: string;
  description: string;
  kind: FieldKind;
  required: boolean;
  nullable: boolean;
  options: string[]; // for "select"
  /** Values to offer for a text field (e.g. the cameras plugged in now); free text stays possible. */
  suggestions: { value: string; label: string }[];
  default: unknown; // undefined: none
}

const isObj = (v: unknown): v is Schema => typeof v === "object" && v !== null && !Array.isArray(v);

/** `X | None` is `anyOf: [X, {type: null}]`: the X part, and whether null is allowed. */
function unwrap(prop: Schema): [Schema, boolean] {
  const any = prop.anyOf;
  if (!Array.isArray(any)) return [prop, false];
  const variants = any.filter(isObj);
  const real = variants.filter((v) => v.type !== "null");
  const nullable = real.length < variants.length;
  return [real.length === 1 ? { ...prop, ...real[0], anyOf: undefined } : prop, nullable];
}

function kindOf(prop: Schema, secret: boolean): [FieldKind, string[]] {
  if (secret) return ["secret", []];
  if (Array.isArray(prop.enum) && prop.enum.every((v) => typeof v === "string")) {
    return ["select", prop.enum as string[]];
  }
  switch (prop.type) {
    case "string":
      return ["text", []];
    case "integer":
      return ["integer", []];
    case "number":
      return ["number", []];
    case "boolean":
      return ["boolean", []];
    default:
      return ["json", []];
  }
}

function suggestionsOf(prop: Schema): { value: string; label: string }[] {
  if (!Array.isArray(prop.suggestions)) return [];
  return prop.suggestions.filter(isObj).flatMap((s) =>
    typeof s.value === "string" ? [{ value: s.value, label: typeof s.label === "string" ? s.label : s.value }] : [],
  );
}

export function setupFields(schema: Schema, secretFields: readonly string[]): SetupField[] {
  const props = isObj(schema.properties) ? schema.properties : {};
  const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
  return Object.entries(props).map(([name, raw]) => {
    const [prop, nullable] = unwrap(isObj(raw) ? raw : {});
    const [kind, options] = kindOf(prop, secretFields.includes(name));
    return {
      name,
      label: typeof prop.title === "string" ? prop.title : name,
      description: typeof prop.description === "string" ? prop.description : "",
      kind,
      required: required.has(name),
      nullable,
      options,
      suggestions: suggestionsOf(prop),
      default: "default" in prop ? prop.default : undefined,
    };
  });
}

/** What the input shows for a stored value (secrets never come back: always ""). */
export function fieldText(field: SetupField, value: unknown): string {
  if (field.kind === "secret" || value === undefined || value === null) return "";
  if (field.kind === "json") return JSON.stringify(value, null, 2);
  return String(value);
}

export type Parsed = { ok: true; value: unknown } | { ok: false; error: string } | { ok: true; empty: true };

/** The value to send for what was typed. Empty means "leave it / back to the default". */
export function parseField(field: SetupField, text: string): Parsed {
  const s = text.trim();
  if (field.kind === "boolean") return { ok: true, value: s === "true" };
  if (s === "") return { ok: true, empty: true };
  switch (field.kind) {
    case "integer":
    case "number": {
      const n = Number(s);
      if (!Number.isFinite(n) || (field.kind === "integer" && !Number.isInteger(n))) {
        return { ok: false, error: field.name };
      }
      return { ok: true, value: n };
    }
    case "json":
      try {
        return { ok: true, value: JSON.parse(s) as unknown };
      } catch {
        return { ok: false, error: field.name };
      }
    default:
      return { ok: true, value: s };
  }
}

export interface SetupChange {
  settings: Record<string, unknown>;
  unset: string[];
  invalid: string[]; // field names that don't parse
}

/** From typed texts to a change: values that differ from what's stored, and cleared fields
 * (unset). A secret left empty keeps its stored value. */
export function setupChange(
  fields: SetupField[],
  texts: Record<string, string>,
  stored: Record<string, unknown>,
): SetupChange {
  const out: SetupChange = { settings: {}, unset: [], invalid: [] };
  for (const f of fields) {
    const text = texts[f.name];
    if (text === undefined) continue;
    const parsed = parseField(f, text);
    if (!parsed.ok) {
      out.invalid.push(f.name);
    } else if ("empty" in parsed) {
      if (f.kind !== "secret" && f.name in stored) out.unset.push(f.name);
    } else if (JSON.stringify(parsed.value) !== JSON.stringify(stored[f.name])) {
      out.settings[f.name] = parsed.value;
    }
  }
  return out;
}
