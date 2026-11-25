// An object: a model of plain values in place, its fields in a FieldSet under its legend; a
// model with lists or models in it is a row that opens its own screen.
import type { FormNode, ObjectNode } from "../../wire.gen";
import { isRecord, type Drafts, type Kind, type WidgetProps } from "../draft";
import { Fields } from "../layout";
import { keyOf, objectDrafts, objectSchema } from "../slot";
import { optionOf } from "./choice";
import { plain } from "./shape";

export const objectKind: Kind<ObjectNode, Drafts> = {
  layout: () => "section",
  compound: true,
  opens: (node) =>
    node.fields.every((slot) => plain(slot.node)) ? null : node,
  draft: (node, value, ctx) =>
    isRecord(value) ? objectDrafts(node.fields, value, ctx) : undefined,
  blank: (node, ctx) => objectDrafts(node.fields, {}, ctx),
  schema: (node, ctx) => objectSchema(node.fields, ctx),
  Widget: ObjectWidget,
};

function ObjectWidget({ node, inner }: WidgetProps<ObjectNode, Drafts>) {
  return <Fields slots={node.fields} scope={inner} />;
}

/** An object's row line: its first two plain values ("cpu · 2 GB"), but the one named `skip`
 * (a list item's title). */
export function summary(
  node: ObjectNode,
  drafts: Drafts,
  skip: string | null = null,
): string {
  const parts: string[] = [];
  for (const slot of node.fields) {
    const draft = drafts[keyOf(slot.name)];
    if (slot.name === skip) continue;
    if (
      !draft ||
      draft.state === "null" ||
      draft.json !== null ||
      typeof draft.draft !== "string"
    )
      continue;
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
