// How a node is drawn, before any draft: a plain value as one input, a list as chips, a
// checkbox group or item rows, and which list items open a screen of their own; a map as a
// list of key and value rows, a tuple's items and a union's variants as slots of their own.
import type {
  FormNode,
  FormSpec,
  JsonValue,
  ListNode,
  MapNode,
  ObjectNode,
  Slot,
  TupleNode,
  UnionNode,
} from "../../wire.gen";
import {
  isRecord,
  resolve,
  type Draft,
  type SdkT,
  type SlotDraft,
  type UnionDraft,
} from "../draft";

const PLAIN: ReadonlySet<FormNode["kind"]> = new Set([
  "text",
  "number",
  "boolean",
  "choice",
  "secret",
  "const",
]);

/** A value drawn as one input. */
export const plain = (node: FormNode): boolean =>
  PLAIN.has(node.kind) || (node.kind === "union" && oneInput(node, {}));

/** Plain values as chips, choices as checkboxes, anything else as a row per item. */
type ListShape = "chips" | "checks" | "items";

export function listShape(node: ListNode): ListShape {
  const item = node.item;
  if ((item.kind === "text" || item.kind === "number") && !item.nullable)
    return "chips";
  if (item.kind === "choice" && !item.nullable) return "checks";
  return "items";
}

/** A model of two plain fields or fewer: its inputs sit in the list's row. */
const small = (node: ObjectNode) =>
  !node.nullable &&
  node.fields.length <= 2 &&
  node.fields.every((slot) => plain(slot.node));

/** The model a list's item opens on a screen of its own; null when the item is drawn in its row. */
export function itemOpens(
  node: ListNode,
  defs: FormSpec["defs"],
): ObjectNode | null {
  const item = resolve(node.item, defs);
  return item.kind === "object" && !small(item) ? item : null;
}

/** A list item's slot: required, with no default, labelled `label` when given. */
export function itemSlot(node: ListNode, label: string | null = null): Slot {
  return {
    name: "item",
    node: label === null ? node.item : { ...node.item, label },
    required: true,
    default: null,
    group: null,
    placeholder: null,
  };
}

/** A list item's path in the drafts: a bare index, which react-hook-form reads as one. */
export const itemPath = (list: string, index: number) =>
  `${list}.draft.${index}`;

/** The index of the item of the list at `list` that holds the field at `target`. */
export function indexIn(list: string, target: string): number | null {
  const prefix = `${list}.draft.`;
  if (!target.startsWith(prefix)) return null;
  const index = target.slice(prefix.length).split(".")[0] ?? "";
  return /^\d+$/.test(index) ? Number(index) : null;
}

/** A list's items, each a slot's draft. */
export const isItems = (draft: Draft): draft is readonly SlotDraft[] =>
  Array.isArray(draft) && draft.every((d) => typeof d === "object");

const required = (name: string, node: FormNode): Slot => ({
  name,
  node,
  required: true,
  default: null,
  group: null,
  placeholder: null,
});

/** A map's rows: a list of small models of a key and a value. Without `t` the rows have no
 * labels (a loc's place needs none). The key is required, so it titles a row, except for the
 * check (`keyRequired` false), which lets an empty key through. */
export function mapRows(node: MapNode, t?: SdkT, keyRequired = true): ListNode {
  const key = {
    ...required("key", { ...node.key, label: t ? t("form.key") : null }),
    required: keyRequired,
  };
  const value = required("value", {
    ...node.value,
    label: node.value.label ?? (t ? t("form.value") : null),
  });
  const row: ObjectNode = {
    kind: "object",
    fields: [key, value],
    label: null,
    help: null,
    nullable: false,
  };
  return {
    kind: "list",
    item: row,
    label: node.label,
    help: node.help,
    nullable: node.nullable,
    min_items: null,
    max_items: null,
    unique: false,
  };
}

/** A tuple's item at `index`: required, with no default, labelled `label` when given. */
export function tupleSlot(
  node: TupleNode,
  index: number,
  label: string | null = null,
): Slot {
  const item = node.items[index]!;
  return required(String(index), label === null ? item : { ...item, label });
}

/** A union's variant at `index`: required, with no default, labelled by the variant. */
export function variantSlot(node: UnionNode, index: number): Slot {
  const variant = node.variants[index]!;
  return required("variant", {
    ...variant.node,
    label: variant.node.label ?? variant.label,
  });
}

/** A variant's path in the drafts: not an index into the values, so a loc leaves it out. */
export const variantPath = (union: string, index: number) =>
  `${union}.draft.variants.${index}`;

/** The variants on the way to the field at `target`: each union's slot and the index picked. */
export function variantsTo(target: string): { path: string; index: number }[] {
  return [...target.matchAll(/\.draft\.variants\.(\d+)/g)].map((m) => ({
    path: target.slice(0, m.index),
    index: Number(m[1]),
  }));
}

export const isUnion = (draft: Draft): draft is UnionDraft =>
  isRecord(draft) &&
  typeof draft.pick === "number" &&
  Array.isArray(draft.variants);

const PLAIN_INPUT: ReadonlySet<FormNode["kind"]> = new Set([
  "text",
  "number",
  "choice",
  "const",
]);

/** A union of plain values that one input holds: text, numbers, choices and consts. */
export const oneInput = (node: UnionNode, defs: FormSpec["defs"]): boolean =>
  node.variants.every((v) => PLAIN_INPUT.has(resolve(v.node, defs).kind));

/** A model holds the object's required keys, and each const of it the object holds matches. */
const fits = (model: ObjectNode, value: { [key: string]: JsonValue }) =>
  model.fields.every((s) =>
    s.name in value
      ? s.node.kind !== "const" || s.node.value === value[s.name]
      : !s.required,
  );

/** The variant whose keys a stored object has: by its tag, else the model that fits it and lacks
 * the fewest of its keys, the first declared on a tie; null when no model fits. */
export function pickVariant(
  node: UnionNode,
  value: JsonValue,
  defs: FormSpec["defs"],
): number | null {
  if (!isRecord(value)) return null;
  if (node.tag !== null) {
    const index = node.variants.findIndex((v) => v.tag === value[node.tag!]);
    return index < 0 ? null : index;
  }
  let best: { index: number; extra: number } | null = null;
  for (const [index, variant] of node.variants.entries()) {
    const model = resolve(variant.node, defs);
    if (model.kind !== "object" || !fits(model, value)) continue;
    const names = new Set(model.fields.map((s) => s.name));
    const extra = Object.keys(value).filter((k) => !names.has(k)).length;
    if (!best || extra < best.extra) best = { index, extra };
  }
  return best?.index ?? null;
}
