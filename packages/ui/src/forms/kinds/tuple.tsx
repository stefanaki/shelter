// A tuple (docs/ui.md §8.5): its items' inputs in one row from `md`, stacked on a phone, each
// item a slot of its own.
import { z } from "zod";
import type { JsonValue, TupleNode } from "../../wire.gen";
import { cn } from "../../lib/utils";
import { useForms } from "../context";
import {
  refuse,
  resolve,
  type Kind,
  type SlotDraft,
  type WidgetProps,
} from "../draft";
import { Field } from "../field";
import { initial, slotSchema } from "../slot";
import { isItems, itemPath, plain, tupleSlot } from "./shape";

export const tupleKind: Kind<TupleNode, readonly SlotDraft[]> = {
  layout: () => "group",
  compound: true,
  draft: (node, value, ctx) => {
    if (!Array.isArray(value) || value.length !== node.items.length)
      return undefined;
    return value.map((v, i) =>
      initial(tupleSlot(node, i), { [String(i)]: v }, ctx),
    );
  },
  blank: (node, ctx) =>
    node.items.map((_, i) => initial(tupleSlot(node, i), {}, ctx)),
  schema: (node, ctx) => {
    const checks = node.items.map((_, i) =>
      slotSchema(tupleSlot(node, i), ctx),
    );
    return z.custom<readonly SlotDraft[]>().transform((draft, zctx) => {
      if (!isItems(draft) || draft.length !== checks.length)
        return refuse(zctx, ctx.t("form.required"));
      const values: JsonValue[] = [];
      let fits = true;
      for (const [i, check] of checks.entries()) {
        const parsed = check.safeParse(draft[i]);
        if (parsed.success) values.push(parsed.data ?? null);
        else {
          fits = false;
          for (const issue of parsed.error.issues)
            zctx.addIssue({
              code: "custom",
              message: issue.message,
              path: [i, ...issue.path],
            });
        }
      }
      return fits ? values : z.NEVER;
    });
  },
  Widget: TupleWidget,
};

function TupleWidget({
  node,
  labelId,
  describedBy,
  inner,
}: WidgetProps<TupleNode, readonly SlotDraft[]>) {
  const { t, defs } = useForms();
  // The tuple's own slot holds its items.
  const tuple = inner.ancestors.at(-1) ?? "";
  const row = node.items.every((item) => plain(resolve(item, defs)));
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      className={cn(
        "flex min-w-0 flex-col gap-4",
        row && "md:flex-row md:items-start",
      )}
    >
      {node.items.map((item, i) => (
        <div key={i} className="min-w-0 md:flex-1">
          <Field
            slot={tupleSlot(
              node,
              i,
              item.label ?? t("form.itemN", { n: i + 1 }),
            )}
            scope={inner}
            at={itemPath(tuple, i)}
          />
        </div>
      ))}
    </div>
  );
}
