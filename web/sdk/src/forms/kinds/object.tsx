// An object drawn in place: its fields in a FieldSet under its legend.
import type { ObjectNode } from "../../api.gen";
import { isRecord, type Drafts, type Kind, type WidgetProps } from "../draft";
import { Fields } from "../layout";
import { objectDrafts, objectSchema } from "../slot";

export const objectKind: Kind<ObjectNode, Drafts> = {
  layout: () => "section",
  draft: (node, value, ctx) => (isRecord(value) ? objectDrafts(node.fields, value, ctx) : undefined),
  blank: (node, ctx) => objectDrafts(node.fields, {}, ctx),
  schema: (node, ctx) => objectSchema(node.fields, ctx),
  Widget: ObjectWidget,
};

function ObjectWidget({ node, inner }: WidgetProps<ObjectNode, Drafts>) {
  return <Fields slots={node.fields} scope={inner} />;
}
