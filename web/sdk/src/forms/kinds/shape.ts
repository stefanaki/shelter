// How a node is drawn, before any draft: a plain value as one input, a list as chips, a
// checkbox group or item rows, and which list items open a screen of their own.
import type { FormNode, FormSpec, ListNode, ObjectNode, Slot } from "../../api.gen";
import { resolve, type Draft, type SlotDraft } from "../draft";

const PLAIN: ReadonlySet<FormNode["kind"]> = new Set(["text", "number", "boolean", "choice", "secret", "const"]);

/** A value drawn as one input. */
export const plain = (node: FormNode): boolean => PLAIN.has(node.kind) || (node.kind === "union" && node.variants.every((v) => plain(v.node)));

/** Plain values as chips, choices as checkboxes, anything else as a row per item. */
export type ListShape = "chips" | "checks" | "items";

export function listShape(node: ListNode): ListShape {
  const item = node.item;
  if ((item.kind === "text" || item.kind === "number") && !item.nullable) return "chips";
  if (item.kind === "choice" && !item.nullable) return "checks";
  return "items";
}

/** A model of two plain fields or fewer: its inputs sit in the list's row. */
const small = (node: ObjectNode) => !node.nullable && node.fields.length <= 2 && node.fields.every((slot) => plain(slot.node));

/** The model a list's item opens on a screen of its own; null when the item is drawn in its row. */
export function itemOpens(node: ListNode, defs: FormSpec["defs"]): ObjectNode | null {
  const item = resolve(node.item, defs);
  return item.kind === "object" && !small(item) ? item : null;
}

/** A list item's slot: required, with no default, labelled `label` when given. */
export function itemSlot(node: ListNode, label: string | null = null): Slot {
  return { name: "item", node: label === null ? node.item : { ...node.item, label }, required: true, default: null, group: null, placeholder: null };
}

/** A list item's path in the drafts: a bare index, which react-hook-form reads as one. */
export const itemPath = (list: string, index: number) => `${list}.draft.${index}`;

/** The index of the item of the list at `list` that holds the field at `target`. */
export function indexIn(list: string, target: string): number | null {
  const prefix = `${list}.draft.`;
  if (!target.startsWith(prefix)) return null;
  const index = target.slice(prefix.length).split(".")[0] ?? "";
  return /^\d+$/.test(index) ? Number(index) : null;
}

/** A list's items, each a slot's draft. */
export const isItems = (draft: Draft): draft is readonly SlotDraft[] => Array.isArray(draft) && draft.every((d) => typeof d === "object");
