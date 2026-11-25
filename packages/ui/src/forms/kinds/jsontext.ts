// JSON as a person edits it: parsed with the place of the first error, formatted, and a
// skeleton of the keys a value needs as the editor's placeholder.
import type { FormNode, FormSpec, JsonValue } from "../../wire.gen";
import { isRecord } from "../draft";

type JsonText =
  { ok: true; value: JsonValue } | { ok: false; line: number; column: number };

export function parseJson(text: string): JsonText {
  try {
    return { ok: true, value: JSON.parse(text) as JsonValue };
  } catch {
    // Browsers word the error each in their own way, and not all give its place.
    const at = errorOffset(text);
    const before = text.slice(0, at).split("\n");
    return {
      ok: false,
      line: before.length,
      column: (before.at(-1)?.length ?? 0) + 1,
    };
  }
}

/** The text indented, or null when it is not JSON. */
export function formatJson(text: string): string | null {
  const parsed = parseJson(text);
  return parsed.ok ? JSON.stringify(parsed.value, null, 2) : null;
}

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const ESCAPE = /\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/y;

/** Where JSON.parse stops: a scan of the grammar that gives up at the first wrong character. */
function errorOffset(text: string): number {
  let i = 0;
  const stop = (): never => {
    throw new RangeError(String(i));
  };
  const space = () => {
    while (i < text.length && " \t\n\r".includes(text[i]!)) i++;
  };
  const expect = (char: string) => (text[i] === char ? i++ : stop());
  const match = (pattern: RegExp) => {
    pattern.lastIndex = i;
    if (!pattern.test(text)) stop();
    i = pattern.lastIndex;
  };
  const string = () => {
    expect('"');
    while (text[i] !== '"') {
      if (i >= text.length || text.charCodeAt(i) < 0x20) stop();
      if (text[i] === "\\") match(ESCAPE);
      else i++;
    }
    i++;
  };
  const value = (): void => {
    space();
    const char = text[i];
    if (char === "{")
      return members("}", () => {
        string();
        space();
        expect(":");
        value();
      });
    if (char === "[") return members("]", value);
    if (char === '"') return string();
    for (const word of ["true", "false", "null"]) {
      if (text.startsWith(word, i)) {
        i += word.length;
        return;
      }
    }
    match(NUMBER);
  };
  const members = (close: string, member: () => void) => {
    i++;
    space();
    if (text[i] === close) {
      i++;
      return;
    }
    for (;;) {
      space();
      member();
      space();
      if (text[i] === close) {
        i++;
        return;
      }
      expect(",");
    }
  };
  try {
    value();
    space();
    if (i < text.length) stop();
  } catch (error) {
    if (error instanceof RangeError) return Number(error.message);
    throw error;
  }
  return i;
}

type Schema = { readonly [key: string]: JsonValue | undefined };

/** A value with the keys that a node needs, each empty of its type. */
export function skeleton(
  node: FormNode,
  defs: FormSpec["defs"],
  depth = 0,
): JsonValue {
  if (depth > 4) return null;
  switch (node.kind) {
    case "text":
    case "secret":
      return "";
    case "number":
      return 0;
    case "boolean":
      return false;
    case "choice":
      return node.options[0]?.value ?? null;
    case "const":
      return node.value;
    case "object":
      return Object.fromEntries(
        node.fields
          .filter((s) => s.required)
          .map((s) => [s.name, skeleton(s.node, defs, depth + 1)]),
      );
    case "list":
      return [];
    case "map":
      return {};
    case "tuple":
      return node.items.map((item) => skeleton(item, defs, depth + 1));
    case "union": {
      const first = node.variants[0];
      return first ? skeleton(first.node, defs, depth + 1) : null;
    }
    case "ref": {
      const def = defs[node.name];
      return def ? skeleton(def, defs, depth + 1) : null;
    }
    case "json":
      return fromSchema(node.schema, node.schema, depth);
  }
}

function fromSchema(schema: Schema, root: Schema, depth: number): JsonValue {
  if (depth > 4) return null;
  const ref = schema.$ref;
  if (typeof ref === "string" && ref.startsWith("#/$defs/")) {
    const def = isRecord(root.$defs)
      ? root.$defs[ref.slice("#/$defs/".length)]
      : undefined;
    return isRecord(def) ? fromSchema(def, root, depth + 1) : null;
  }
  const choices = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(choices)) {
    const first = choices.find((c) => isRecord(c) && c.type !== "null");
    return isRecord(first) ? fromSchema(first, root, depth + 1) : null;
  }
  if ("const" in schema) return schema.const ?? null;
  if (Array.isArray(schema.enum)) return schema.enum[0] ?? null;
  switch (schema.type) {
    case "string":
      return "";
    case "integer":
    case "number":
      return 0;
    case "boolean":
      return false;
    case "array":
      return [];
    case "object": {
      const props = isRecord(schema.properties) ? schema.properties : {};
      const required = Array.isArray(schema.required)
        ? schema.required.filter((k) => typeof k === "string")
        : [];
      return Object.fromEntries(
        required.map((k) => [
          k,
          isRecord(props[k]) ? fromSchema(props[k], root, depth + 1) : null,
        ]),
      );
    }
    default:
      return null;
  }
}
