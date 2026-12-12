import type { JsonValue } from "./wire.gen";

/** Words a label keeps in capitals, as the hub's form labels do (`shelter.forms.labels`). */
const ACRONYMS = new Set([
  "api",
  "ca",
  "dns",
  "fps",
  "http",
  "https",
  "id",
  "ip",
  "lqi",
  "mac",
  "tls",
  "tv",
  "uri",
  "url",
]);

/** A key as a label, in sentence case with acronyms in capitals: `rain_prob` gives "Rain
 * prob", `ca_cert` "CA cert", `latestAt` "Latest at". A word in capitals stays as it is. */
export function labelOf(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_.-]+/)
    .filter((w) => w !== "")
    .map((w) => {
      if (ACRONYMS.has(w.toLowerCase())) return w.toUpperCase();
      return /^[A-Z][a-z0-9]*$/.test(w) ? w.toLowerCase() : w;
    });
  const [first, ...rest] = words;
  if (first === undefined) return name;
  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(" ");
}

/** A field as a person reads it. */
export interface SchemaLabel {
  /** The field's title, else its key as a label: never the key itself. */
  label: string;
  /** The labels of the fields on the way to it, outermost first, ending with `label`. */
  trail: string[];
  /** The unit its value is in (`Unit(…)`, `x-shelter-unit`), if the schema names one. */
  unit: string | null;
  description: string | null;
}

type Schema = Readonly<Record<string, JsonValue>>;

const isSchema = (v: unknown): v is Schema =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const str = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : null;

/** The title Pydantic writes for a field that has none of its own (`rain_prob` → "Rain
 * Prob"): it is the key, not a label, so the key's own label replaces it. */
function generatedTitle(key: string): string {
  return key
    .toLowerCase()
    .replace(
      /(^|[^a-z])([a-z])/g,
      (_, before: string, letter: string) => before + letter.toUpperCase(),
    )
    .replaceAll("_", " ")
    .trim();
}

/** The members of a node: itself and those of its union. */
function members(node: Schema): Schema[] {
  const union = [node.anyOf, node.oneOf, node.allOf].flatMap((list) =>
    Array.isArray(list) ? list.filter(isSchema) : [],
  );
  return [node, ...union];
}

/** A node with its `$ref` followed, from the root's `$defs` (or `definitions`). */
function resolved(node: Schema, root: Schema, depth = 0): Schema {
  const ref = str(node.$ref);
  if (ref === null || depth > 8) return node;
  const defs = root.$defs ?? root.definitions;
  const target = isSchema(defs)
    ? defs[ref.slice(ref.lastIndexOf("/") + 1)]
    : undefined;
  return isSchema(target) ? resolved(target, root, depth + 1) : node;
}

/** The first of `key` written on a node or a member of its union, not on a model it refers
 * to: a model's title names the model, not the field. */
function written(node: Schema, key: string): string | null {
  for (const member of members(node)) {
    const value = str(member[key]);
    if (value !== null) return value;
  }
  return null;
}

/** The node under `node` for one segment of a path: a property, or a list's item. */
function child(node: Schema, segment: string, root: Schema): Schema | null {
  for (const member of members(node)) {
    const shape = resolved(member, root);
    if (isSchema(shape.properties) && isSchema(shape.properties[segment]))
      return shape.properties[segment];
    if (/^\d+$/.test(segment) && isSchema(shape.items)) return shape.items;
    // A member of a union may itself be a reference to the model that has the field.
    if (shape !== member) {
      const found = child(shape, segment, root);
      if (found) return found;
    }
  }
  return null;
}

/** The label, unit and description of the field at `path` (dotted, a list's items by
 * index: `days.0.high`) in a JSON Schema: its own title, else its key as a label. A path the
 * schema does not have still gets its keys as labels. */
export function fieldLabel(
  schema: Schema | null | undefined,
  path: string,
): SchemaLabel {
  const segments = path.split(".").filter((s) => s !== "");
  const trail: string[] = [];
  let node: Schema | null = schema ?? null;
  let unit: string | null = null;
  let description: string | null = null;
  for (const segment of segments) {
    node = node && schema ? child(node, segment, schema) : null;
    if (/^\d+$/.test(segment)) continue;
    const title = node ? written(node, "title") : null;
    trail.push(
      title !== null && title !== generatedTitle(segment)
        ? title
        : labelOf(segment),
    );
    unit = node ? written(node, "x-shelter-unit") : null;
    description = node ? written(node, "description") : null;
  }
  const label = trail.at(-1) ?? labelOf(path);
  return { label, trail: trail.length ? trail : [label], unit, description };
}
