// An object: a model of plain values in place, its fields in a FieldSet under its legend; a
// model with lists or models in it is a row that opens its own screen.
import type { FormNode, ObjectNode } from "../../api.gen";
import { isRecord, type Drafts, type Kind, type WidgetProps } from "../draft";
import { Fields } from "../layout";
import { keyOf, objectDrafts, objectSchema } from "../slot";
import { optionOf } from "./choice";

const PLAIN: ReadonlySet<FormNode["kind"]> = new Set(["text", "number", "boolean", "choice", "secret", "const"]);

/** A value drawn as one input. */
export const plain = (node: FormNode): boolean => PLAIN.has(node.kind) || (node.kind === "union" && node.variants.every((v) => plain(v.node)));

export const objectKind: Kind<ObjectNode, Drafts> = {
  layout: () => "section",
  compound: true,
  opens: (node) => (node.fields.every((slot) => plain(slot.node)) ? null : node),
  draft: (node, value, ctx) => (isRecord(value) ? objectDrafts(node.fields, value, ctx) : undefined),
  blank: (node, ctx) => objectDrafts(node.fields, {}, ctx),
  schema: (node, ctx) => objectSchema(node.fields, ctx),
  Widget: ObjectWidget,
};

function ObjectWidget({ node, inner }: WidgetProps<ObjectNode, Drafts>) {
  return <Fields slots={node.fields} scope={inner} />;
}

/** An object's row line: its first two plain values ("cpu · 2 GB"). */
export function summary(node: ObjectNode, drafts: Drafts): string {
  const parts: string[] = [];
  for (const slot of node.fields) {
    const draft = drafts[keyOf(slot.name)];
    if (!draft || draft.state === "null" || draft.json !== null || typeof draft.draft !== "string") continue;
    const text = shown(slot.node, draft.draft.trim());
    if (text) parts.push(text);
    if (parts.length === 2) break;
  }
  return parts.join(" · ");
}

function shown(node: FormNode, text: string): string | null {
  if (!text) return null;
  if (node.kind === "text") return text;
  if (node.kind === "number") return node.unit ? `${text} ${node.unit}` : text;
  if (node.kind === "choice") {
    const value = optionOf(node, text);
    return node.options.find((o) => o.value === value)?.label ?? null;
  }
  return null;
}
