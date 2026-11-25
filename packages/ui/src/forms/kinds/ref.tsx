// A ref: a model that holds itself, drawn as the node it names, one screen per level. A level
// with nothing stored is drafted when its screen opens or the form is checked, so a blank
// draft does not recurse for ever.
import { z } from "zod";
import type { JsonValue, RefNode } from "../../wire.gen";
import { useForms } from "../context";
import {
  kindOf,
  resolve,
  type Draft,
  type Drafts,
  type Kind,
  type WidgetProps,
} from "../draft";
import { fill } from "../slot";

export const refKind: Kind<RefNode, Draft> = {
  layout: () => "field",
  draft: (node, value, ctx) => {
    const target = resolve(node, ctx.defs);
    return kindOf(ctx.kinds, target).draft(target, value, ctx);
  },
  blank: (node, ctx) => {
    const target = resolve(node, ctx.defs);
    return target.kind === "object"
      ? {}
      : kindOf(ctx.kinds, target).blank(target, ctx);
  },
  schema: (node, ctx) =>
    z.lazy(() => {
      const target = resolve(node, ctx.defs);
      const schema = kindOf(ctx.kinds, target).schema(target, ctx);
      if (target.kind !== "object") return schema;
      return z
        .custom<Draft>()
        .transform((drafts) => fill(target.fields, drafts as Drafts, ctx))
        .pipe(schema as z.ZodType<JsonValue | undefined, Drafts>);
    }) as z.ZodType<JsonValue | undefined, Draft>,
  Widget: RefWidget,
};

function RefWidget(props: WidgetProps<RefNode, Draft>) {
  const { kinds, defs } = useForms();
  const target = resolve(props.node, defs);
  const Widget = kindOf(kinds, target).Widget;
  return <Widget {...props} node={target} />;
}
