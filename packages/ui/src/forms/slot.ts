// A slot's draft and its states: set from a stored value or the default, edited, reset, and
// turned back into JSON. The slot owns whether a value is there; its kind owns the value.
import { z } from "zod";
import type {
  FormNode,
  FormSpec,
  JsonValue,
  ObjectNode,
  Slot,
  UnionNode,
} from "../wire.gen";
import {
  isRecord,
  kindOf,
  refuse,
  resolve,
  type Draft,
  type Drafts,
  type Kind,
  type KindContext,
  type SlotDraft,
} from "./draft";
import { parseJson } from "./kinds/jsontext";
import {
  isItems,
  isUnion,
  itemSlot,
  listShape,
  mapRows,
  pickVariant,
  tupleSlot,
  variantSlot,
} from "./kinds/shape";

export type Stored = Readonly<Record<string, JsonValue | undefined>>;
export type Values = Record<string, JsonValue>;

export const join = (path: string, name: string) =>
  path ? `${path}.${name}` : name;

/** A slot's key in react-hook-form's paths, which split at dots, brackets and quotes and read
 * digits as array indexes. */
export const keyOf = (name: string) =>
  `$${name.replace(/[%.[\]'"]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;

/** The name of a slot's key: `keyOf` undone. */
export const nameOf = (key: string) =>
  key
    .slice(1)
    .replace(/%([0-9a-f]{2})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    );

/** The one slot of a form whose root is JSON: the compiler could not read the model. */
export const WHOLE = "JSON";

/** The slots of the form's first screen: the root's fields, or the whole value as JSON. */
export function rootSlots(form: FormSpec): Slot[] {
  if (form.root.kind === "object") return form.root.fields;
  return [
    {
      name: WHOLE,
      node: form.root,
      required: true,
      default: null,
      group: null,
      placeholder: null,
    },
  ];
}

/** A slot's draft from the object that holds it: its stored value, else its default. */
export function initial(
  slot: Slot,
  stored: Stored,
  ctx: KindContext,
): SlotDraft {
  const value = stored[slot.name];
  const kind = kindOf(ctx.kinds, slot.node);
  if (value === undefined) {
    if (slot.default) return unset(slot, ctx);
    return {
      state: slot.node.nullable ? "null" : "value",
      draft: kind.blank(slot.node, ctx),
      json: null,
    };
  }
  if (value === null && slot.node.nullable)
    return { state: "null", draft: kind.blank(slot.node, ctx), json: null };
  const draft = kind.draft(slot.node, value, ctx);
  if (draft !== undefined) return { state: "value", draft, json: null };
  // A plugin changed the field's type: the value stays, as JSON, until reset.
  return {
    state: "value",
    draft: kind.blank(slot.node, ctx),
    json: JSON.stringify(value, null, 2),
  };
}

/** The slot showing its default, which is not sent. */
export function unset(slot: Slot, ctx: KindContext): SlotDraft {
  const kind = kindOf(ctx.kinds, slot.node);
  const value = slot.default?.value ?? null;
  const draft =
    value === null && slot.node.nullable
      ? undefined
      : kind.draft(slot.node, value, ctx);
  return {
    state: "unset",
    draft: draft ?? kind.blank(slot.node, ctx),
    json: null,
  };
}

/** The slot after its widget changed the draft. An emptied nullable field is null, or unset
 * when null is its default. */
export function edited(
  slot: Slot,
  kind: Kind<Slot["node"], Draft>,
  draft: Draft,
): SlotDraft {
  if (slot.node.nullable && kind.isBlank?.(draft)) {
    return {
      state: slot.default?.value === null ? "unset" : "null",
      draft,
      json: null,
    };
  }
  return { state: "value", draft, json: null };
}

/** It has a value of its own and a default to go back to: it shows a dot and a reset button. */
export const changed = (slot: Slot, draft: SlotDraft) =>
  draft.state !== "unset" && slot.default !== null;

export function objectDrafts(
  slots: readonly Slot[],
  stored: Stored,
  ctx: KindContext,
): Drafts {
  return Object.fromEntries(
    slots.map((slot) => [keyOf(slot.name), initial(slot, stored, ctx)]),
  );
}

/** An object's drafts with the slots they lack drafted as if nothing were stored: a ref's
 * level below is drafted only when its screen opens or the form is checked. */
export function fill(
  slots: readonly Slot[],
  drafts: Drafts,
  ctx: KindContext,
): Drafts {
  return Object.fromEntries(
    slots.map((slot) => [
      keyOf(slot.name),
      drafts[keyOf(slot.name)] ?? initial(slot, {}, ctx),
    ]),
  );
}

/** What an object's drafts hold so far, unset slots left out: each slot that checks out, and
 * of a nested object or list the parts of it that do. */
function partial(
  slots: readonly Slot[],
  drafts: Drafts,
  ctx: KindContext,
): Values {
  const out: Values = {};
  for (const slot of slots) {
    const draft = drafts[keyOf(slot.name)];
    const value = draft && soFar(slot, draft, ctx);
    if (value !== undefined) out[slot.name] = value;
  }
  return out;
}

/** What a slot holds so far: its value when it checks out, else an object's fields and a
 * list's items that do; undefined when unset or when nothing does. */
export function soFar(
  slot: Slot,
  draft: SlotDraft,
  ctx: KindContext,
): JsonValue | undefined {
  const parsed = slotSchema(slot, ctx).safeParse(draft);
  if (parsed.success) return parsed.data;
  if (draft.state !== "value" || draft.json !== null) return undefined;
  const node = resolve(slot.node, ctx.defs);
  if (node.kind === "object" && isRecord(draft.draft))
    return partial(node.fields, draft.draft as Drafts, ctx);
  if (
    node.kind === "list" &&
    listShape(node) === "items" &&
    isItems(draft.draft)
  )
    return itemsSoFar(itemSlot(node), draft.draft, ctx);
  if (node.kind === "map" && isItems(draft.draft)) {
    // A row counts once its key and its value do.
    const rows = itemsSoFar(itemSlot(mapRows(node)), draft.draft, ctx).filter(
      isRecord,
    );
    return Object.fromEntries(
      rows.flatMap((row) =>
        typeof row.key === "string" && row.value !== undefined
          ? [[row.key, row.value]]
          : [],
      ),
    );
  }
  if (node.kind === "tuple" && isItems(draft.draft))
    return draft.draft.map((d, i) => soFar(tupleSlot(node, i), d, ctx) ?? null);
  if (node.kind === "union" && isUnion(draft.draft)) {
    const { pick, variants } = draft.draft;
    const variant = variants[pick];
    return (
      variant &&
      tagged(node, pick, soFar(variantSlot(node, pick), variant, ctx))
    );
  }
  return undefined;
}

function itemsSoFar(
  item: Slot,
  drafts: readonly SlotDraft[],
  ctx: KindContext,
): JsonValue[] {
  return drafts.flatMap((d) => {
    const value = soFar(item, d, ctx);
    return value === undefined ? [] : [value];
  });
}

/** A variant's value with its union's tag: a tag with a default is sent even when unset. */
export function tagged(
  node: UnionNode,
  pick: number,
  value: JsonValue | undefined,
): JsonValue | undefined {
  const tag = node.variants[pick]?.tag;
  if (
    node.tag === null ||
    tag === null ||
    tag === undefined ||
    !isRecord(value)
  )
    return value;
  return { ...value, [node.tag]: tag };
}

/** From a slot's draft to its value: undefined when unset, so it is left out. */
export function slotSchema(
  slot: Slot,
  ctx: KindContext,
): z.ZodType<JsonValue | undefined, SlotDraft> {
  const { t } = ctx;
  const check = kindOf(ctx.kinds, slot.node).schema(slot.node, {
    ...ctx,
    required: slot.required,
  });
  return z.custom<SlotDraft>().transform((draft, zctx) => {
    if (draft.state === "unset") return undefined;
    if (draft.state === "null") return null;
    if (draft.json !== null) {
      if (draft.json.trim() === "")
        return slot.node.nullable ? null : refuse(zctx, t("form.required"));
      const parsed = parseJson(draft.json);
      if (parsed.ok) return parsed.value;
      zctx.addIssue({
        code: "custom",
        message: t("form.jsonAt", { line: parsed.line, column: parsed.column }),
        path: ["draft"],
      });
      return z.NEVER;
    }
    const parsed = check.safeParse(draft.draft);
    if (parsed.success) return parsed.data;
    // Each issue lands on the draft of the slot it belongs to, nested ones too.
    for (const issue of parsed.error.issues)
      zctx.addIssue({
        code: "custom",
        message: issue.message,
        path: ["draft", ...issue.path],
      });
    return z.NEVER;
  });
}

/** From an object's slots to its value, without the unset ones. */
export function objectSchema(
  slots: readonly Slot[],
  ctx: KindContext,
): z.ZodType<Values, Drafts> {
  const shape = Object.fromEntries(
    slots.map((slot) => [keyOf(slot.name), slotSchema(slot, ctx)]),
  );
  const schema = z
    .object(shape)
    .transform((values: Record<string, JsonValue | undefined>) => {
      const out: Values = {};
      for (const slot of slots) {
        const value = values[keyOf(slot.name)];
        if (value !== undefined) out[slot.name] = value;
      }
      return out;
    });
  return schema as unknown as z.ZodType<Values, Drafts>;
}

/** The stored keys that the form has no slot for, nested objects' and list items' too
 * ("first.extra", "outputs.0.extra"). */
export function staleKeys(
  node: ObjectNode,
  stored: Stored,
  defs: FormSpec["defs"],
  prefix = "",
): string[] {
  const names = new Map(node.fields.map((slot) => [slot.name, slot]));
  return Object.keys(stored).flatMap((key) => {
    const slot = names.get(key);
    const value = stored[key];
    if (value === undefined) return [];
    if (!slot) return [join(prefix, key)];
    return staleIn(slot.node, value, defs, join(prefix, key));
  });
}

/** The stale keys inside one value of `node`: through objects, list items, a map's values, a
 * tuple's items and the variant a value picks. */
export function staleIn(
  node: FormNode,
  value: JsonValue,
  defs: FormSpec["defs"],
  prefix = "",
): string[] {
  const inner = resolve(node, defs);
  const at = (item: FormNode, v: JsonValue, key: string | number) =>
    v === null ? [] : staleIn(item, v, defs, join(prefix, String(key)));
  if (inner.kind === "object" && isRecord(value))
    return staleKeys(inner, value, defs, prefix);
  if (
    inner.kind === "list" &&
    listShape(inner) === "items" &&
    Array.isArray(value)
  )
    return value.flatMap((item, i) => at(inner.item, item, i));
  if (inner.kind === "map" && isRecord(value))
    return Object.entries(value).flatMap(([key, v]) => at(inner.value, v, key));
  if (inner.kind === "tuple" && Array.isArray(value))
    return inner.items.flatMap((item, i) =>
      i < value.length ? at(item, value[i]!, i) : [],
    );
  if (inner.kind === "union") {
    const pick = pickVariant(inner, value, defs);
    return pick === null
      ? []
      : staleIn(inner.variants[pick]!.node, value, defs, prefix);
  }
  return [];
}
