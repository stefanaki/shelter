// A map (docs/ui.md §8.5): its entries as a list of key and value rows, small models drawn as
// rows of inputs; a larger value makes each row open its screen, as a list's item does.
import { z } from "zod";
import type { JsonValue, MapNode } from "../../wire.gen";
import { useForms } from "../context";
import {
  isRecord,
  refuse,
  type Drafts,
  type Kind,
  type SlotDraft,
  type WidgetProps,
} from "../draft";
import { keyOf } from "../slot";
import { ItemsWidget } from "./items";
import { listKind } from "./list";
import { isItems, mapRows } from "./shape";

export const mapKind: Kind<MapNode, readonly SlotDraft[]> = {
  layout: () => "group",
  compound: true,
  draft: (node, value, ctx) => {
    if (!isRecord(value)) return undefined;
    const rows = listKind.draft(
      mapRows(node),
      Object.entries(value).map(([key, v]) => ({ key, value: v })),
      ctx,
    );
    return rows && isItems(rows) ? rows : undefined;
  },
  blank: () => [],
  schema: (node, ctx) => {
    // A key may be empty, unless its own node refuses it.
    const rows = listKind.schema(mapRows(node, undefined, false), ctx);
    return z.custom<readonly SlotDraft[]>().transform((draft, zctx) => {
      const parsed = rows.safeParse(draft);
      if (!parsed.success) {
        for (const issue of parsed.error.issues)
          zctx.addIssue({
            code: "custom",
            message: issue.message,
            path: issue.path,
          });
        return z.NEVER;
      }
      const entries = (Array.isArray(parsed.data) ? parsed.data : [])
        .filter(isRecord)
        .map((row): [string, JsonValue] => [
          String(row.key),
          row.value ?? null,
        ]);
      if (new Set(entries.map(([key]) => key)).size < entries.length)
        return refuse(zctx, ctx.t("form.uniqueKeys"));
      return Object.fromEntries(entries);
    });
  },
  Widget: MapWidget,
};

function MapWidget(props: WidgetProps<MapNode, readonly SlotDraft[]>) {
  const { t } = useForms();
  return (
    <ItemsWidget
      {...props}
      node={mapRows(props.node, t)}
      items={isItems(props.draft) ? props.draft : []}
    />
  );
}

/** The row of a map's rows whose key is `key`, or null. */
export function keyRow(
  rows: SlotDraft["draft"] | undefined,
  key: string,
): number | null {
  if (rows === undefined || !isItems(rows)) return null;
  const index = rows.findIndex(
    (row) =>
      isRecord(row.draft) && (row.draft as Drafts)[keyOf("key")]?.draft === key,
  );
  return index < 0 ? null : index;
}
