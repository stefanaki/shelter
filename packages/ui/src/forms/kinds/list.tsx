// A list: plain values as chips, choices as a checkbox group (a multi-select Combobox when
// long), anything else as a row per item (kinds/items.tsx). An empty list is a value.
import { XIcon } from "@phosphor-icons/react";
import { useState, type KeyboardEvent } from "react";
import { z } from "zod";
import type { ChoiceNode, JsonValue, ListNode } from "../../wire.gen";
import { Badge } from "../../components/ui/badge";
import { Checkbox } from "../../components/ui/checkbox";
import { Label } from "../../components/ui/label";
import { cn } from "../../lib/utils";
import { useForms } from "../context";
import {
  kindOf,
  refuse,
  type Draft,
  type Kind,
  type KindContext,
  type Layout,
  type SdkT,
  type SlotDraft,
  type WidgetProps,
} from "../draft";
import { initial, slotSchema } from "../slot";
import { keyOf, optionKey, SELECT } from "./choice";
import { Combobox } from "./combobox";
import { ItemsWidget } from "./items";
import { rangeText } from "./limits";
import { isItems, itemSlot, listShape } from "./shape";

type ListDraft = readonly string[] | readonly SlotDraft[];

const isValues = (draft: Draft): draft is readonly string[] =>
  Array.isArray(draft) && draft.every((d) => typeof d === "string");

/** A list item's draft from its stored value: one that its kind cannot hold opens as JSON. */
const itemDraft = (
  node: ListNode,
  value: JsonValue,
  ctx: KindContext,
): SlotDraft => initial(itemSlot(node), { item: value }, ctx);

function valueDrafts(
  node: ListNode,
  value: JsonValue,
  ctx: KindContext,
): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const item = node.item;
  const drafts = value.map((v) =>
    item.kind === "choice"
      ? optionKey(item, v)
      : kindOf(ctx.kinds, item).draft(item, v, ctx),
  );
  return drafts.every((d): d is string => typeof d === "string")
    ? drafts
    : undefined;
}

function checkItems(
  node: ListNode,
  values: JsonValue[],
  t: SdkT,
  ctx: z.RefinementCtx,
): JsonValue[] {
  if (
    node.unique &&
    new Set(values.map((v) => JSON.stringify(v))).size < values.length
  )
    return refuse(ctx, t("form.unique"));
  return values;
}

/** The number of items, refused before the items so its message is the list's own. */
function checkCount(
  node: ListNode,
  count: number,
  t: SdkT,
  ctx: z.RefinementCtx,
): boolean {
  if (node.min_items !== null && count < node.min_items)
    ctx.addIssue({
      code: "custom",
      message: t("form.minItems", { min: node.min_items }),
    });
  else if (node.max_items !== null && count > node.max_items)
    ctx.addIssue({
      code: "custom",
      message: t("form.maxItems", { max: node.max_items }),
    });
  else return true;
  return false;
}

export const listKind: Kind<ListNode, ListDraft> = {
  layout: (node): Layout => {
    const shape = listShape(node);
    if (shape === "items") return "group";
    return shape === "checks" &&
      (node.item as ChoiceNode).options.length <= SELECT
      ? "group"
      : "field";
  },
  compound: true,
  draft: (node, value, ctx) => {
    if (listShape(node) !== "items") return valueDrafts(node, value, ctx);
    return Array.isArray(value)
      ? value.map((v) => itemDraft(node, v, ctx))
      : undefined;
  },
  blank: () => [],
  schema: (node, ctx) => {
    const { t } = ctx;
    if (listShape(node) === "items") {
      const check = slotSchema(itemSlot(node), ctx);
      return z.custom<ListDraft>().transform((draft, zctx) => {
        if (!isItems(draft)) return refuse(zctx, t("form.required"));
        let fits = checkCount(node, draft.length, t, zctx);
        const values: JsonValue[] = [];
        for (const [i, item] of draft.entries()) {
          const parsed = check.safeParse(item);
          if (parsed.success) values.push(parsed.data ?? null);
          else {
            fits = false;
            // Each issue lands on the item's own draft, or on a field inside it.
            for (const issue of parsed.error.issues)
              zctx.addIssue({
                code: "custom",
                message: issue.message,
                path: [i, ...issue.path],
              });
          }
        }
        return fits ? checkItems(node, values, t, zctx) : z.NEVER;
      });
    }
    const item = node.item;
    const check = kindOf(ctx.kinds, item).schema(item, {
      ...ctx,
      required: true,
    });
    return z.custom<ListDraft>().transform((draft, zctx) => {
      if (!isValues(draft)) return refuse(zctx, t("form.required"));
      if (!checkCount(node, draft.length, t, zctx)) return z.NEVER;
      const values: JsonValue[] = [];
      for (const [i, text] of draft.entries()) {
        const parsed = check.safeParse(text);
        if (!parsed.success)
          return refuse(
            zctx,
            t("form.item", {
              n: i + 1,
              message: parsed.error.issues[0]?.message ?? "",
            }),
          );
        if (parsed.data !== undefined) values.push(parsed.data);
      }
      return checkItems(node, values, t, zctx);
    });
  },
  limits: (node, t) => {
    const range = rangeText(t, { min: node.min_items, max: node.max_items });
    return range === null ? null : t("form.items", { range });
  },
  Widget: ListWidget,
};

function ListWidget(props: WidgetProps<ListNode, ListDraft>) {
  const { node, draft } = props;
  const shape = listShape(node);
  if (shape === "items")
    return <ItemsWidget {...props} items={isItems(draft) ? draft : []} />;
  const items = isValues(draft) ? draft : [];
  if (shape === "checks")
    return <Checks {...props} item={node.item as ChoiceNode} items={items} />;
  return <Chips {...props} items={items} />;
}

type ItemsProps = WidgetProps<ListNode, ListDraft> & {
  items: readonly string[];
};

/** Plain values as chips, with an input that adds one on Enter, a comma or leaving it. */
function Chips({
  node,
  items,
  onChange,
  id,
  describedBy,
  invalid,
  placeholder,
}: ItemsProps) {
  const { t } = useForms();
  const [typed, setTyped] = useState("");
  const add = () => {
    const text = typed.trim();
    if (text) onChange([...items, text]);
    setTyped("");
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add();
    } else if (e.key === "Backspace" && typed === "" && items.length) {
      onChange(items.slice(0, -1));
    }
  };
  const numeric = node.item.kind === "number";
  return (
    <div
      className={cn(
        "flex min-h-9 w-full min-w-0 flex-wrap items-center gap-1.5 rounded-md border border-input bg-transparent px-2 py-1.5 shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30",
        invalid && "border-destructive",
      )}
    >
      {items.map((text, i) => (
        <Badge
          key={`${i}:${text}`}
          variant="secondary"
          className="max-w-full gap-0.5 pr-0.5"
        >
          <span className="truncate">{text}</span>
          <button
            type="button"
            aria-label={t("form.removeValue", { value: text })}
            className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            <XIcon aria-hidden className="size-3" />
          </button>
        </Badge>
      ))}
      <input
        id={id}
        value={typed}
        inputMode={numeric ? "decimal" : undefined}
        placeholder={
          items.length ? undefined : (placeholder ?? t("form.addValue"))
        }
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="off"
        className="h-6 min-w-24 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={add}
      />
    </div>
  );
}

/** Choices as checkboxes, one per line; a multi-select Combobox when there are many. */
function Checks({
  item,
  items,
  onChange,
  id,
  labelId,
  describedBy,
  invalid,
}: ItemsProps & { item: ChoiceNode }) {
  const toggle = (key: string) => {
    const on = new Set(
      items.includes(key) ? items.filter((k) => k !== key) : [...items, key],
    );
    onChange(item.options.map((o) => keyOf(o.value)).filter((k) => on.has(k)));
  };
  if (item.options.length > SELECT) {
    const options = item.options.map((o) => ({
      key: keyOf(o.value),
      label: o.label,
    }));
    return (
      <Combobox
        id={id}
        options={options}
        selected={items}
        multiple
        onPick={toggle}
        describedBy={describedBy}
        invalid={invalid}
      />
    );
  }
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      className="flex flex-col gap-3"
    >
      {item.options.map((o, i) => {
        const key = keyOf(o.value);
        const box = `${id}-${i}`;
        return (
          <div key={key} className="flex items-center gap-3">
            <Checkbox
              id={box}
              checked={items.includes(key)}
              aria-invalid={invalid || undefined}
              onCheckedChange={() => toggle(key)}
            />
            <Label htmlFor={box} className="font-normal">
              {o.label}
            </Label>
          </div>
        );
      })}
    </div>
  );
}
