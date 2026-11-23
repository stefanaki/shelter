// A list: plain values as chips, choices as a checkbox group (a multi-select Combobox when
// long). A list of anything else is edited as JSON until slice 42d. An empty list is a value.
import { XIcon } from "@phosphor-icons/react";
import { useState, type KeyboardEvent } from "react";
import { z } from "zod";
import type { ChoiceNode, JsonValue, ListNode } from "../../api.gen";
import { Badge } from "../../components/ui/badge";
import { Checkbox } from "../../components/ui/checkbox";
import { Label } from "../../components/ui/label";
import { cn } from "../../lib/utils";
import { useForms } from "../context";
import { kindOf, refuse, type Kind, type KindContext, type Layout, type SdkT, type WidgetProps } from "../draft";
import { keyOf, optionKey, SELECT } from "./choice";
import { Combobox } from "./combobox";
import { jsonKind } from "./json";
import { rangeText } from "./limits";

type Shape = "chips" | "checks" | "json";
type ListDraft = readonly string[] | string;

function shapeOf(node: ListNode): Shape {
  const item = node.item;
  if ((item.kind === "text" || item.kind === "number") && !item.nullable) return "chips";
  if (item.kind === "choice" && !item.nullable) return "checks";
  return "json";
}

const json = jsonKind<ListNode>();
const isItems = (draft: ListDraft): draft is readonly string[] => Array.isArray(draft);

function itemDrafts(node: ListNode, value: JsonValue, ctx: KindContext): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const item = node.item;
  const drafts = value.map((v) => (item.kind === "choice" ? optionKey(item, v) : kindOf(ctx.kinds, item).draft(item, v, ctx)));
  return drafts.every((d): d is string => typeof d === "string") ? drafts : undefined;
}

function checkItems(node: ListNode, values: JsonValue[], t: SdkT, ctx: z.RefinementCtx): JsonValue[] {
  if (node.min_items !== null && values.length < node.min_items) return refuse(ctx, t("form.minItems", { min: node.min_items }));
  if (node.max_items !== null && values.length > node.max_items) return refuse(ctx, t("form.maxItems", { max: node.max_items }));
  const seen = values.map((v) => JSON.stringify(v));
  if (node.unique && new Set(seen).size < seen.length) return refuse(ctx, t("form.unique"));
  return values;
}

export const listKind: Kind<ListNode, ListDraft> = {
  layout: (node): Layout => {
    const shape = shapeOf(node);
    return shape === "checks" && (node.item as ChoiceNode).options.length <= SELECT ? "group" : "field";
  },
  draft: (node, value, ctx) => (shapeOf(node) === "json" ? json.draft(node, value, ctx) : itemDrafts(node, value, ctx)),
  blank: (node, ctx) => (shapeOf(node) === "json" ? json.blank(node, ctx) : []),
  isBlank: (draft) => !isItems(draft) && draft.trim() === "",
  schema: (node, ctx) => {
    const { t } = ctx;
    if (shapeOf(node) === "json") return json.schema(node, ctx) as z.ZodType<JsonValue | undefined, ListDraft>;
    const item = node.item;
    const check = kindOf(ctx.kinds, item).schema(item, { ...ctx, required: true });
    return z.custom<ListDraft>().transform((draft, zctx) => {
      if (!isItems(draft)) return refuse(zctx, t("form.required"));
      const values: JsonValue[] = [];
      for (const [i, text] of draft.entries()) {
        const parsed = check.safeParse(text);
        if (!parsed.success) return refuse(zctx, t("form.item", { n: i + 1, message: parsed.error.issues[0]?.message ?? "" }));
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
  const { node, draft, onChange } = props;
  const items = isItems(draft) ? draft : [];
  const shape = shapeOf(node);
  if (shape === "json" || !isItems(draft)) {
    const Json = json.Widget;
    return <Json {...props} draft={isItems(draft) ? "" : draft} onChange={onChange} />;
  }
  if (shape === "checks") return <Checks {...props} item={node.item as ChoiceNode} items={items} />;
  return <Chips {...props} items={items} />;
}

type ItemsProps = WidgetProps<ListNode, ListDraft> & { items: readonly string[] };

/** Plain values as chips, with an input that adds one on Enter, a comma or leaving it. */
function Chips({ node, items, onChange, id, describedBy, invalid, placeholder }: ItemsProps) {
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
        <Badge key={`${i}:${text}`} variant="secondary" className="max-w-full gap-0.5 pr-0.5">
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
        placeholder={items.length ? undefined : (placeholder ?? t("form.addValue"))}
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
function Checks({ item, items, onChange, id, labelId, describedBy, invalid }: ItemsProps & { item: ChoiceNode }) {
  const toggle = (key: string) => {
    const on = new Set(items.includes(key) ? items.filter((k) => k !== key) : [...items, key]);
    onChange(item.options.map((o) => keyOf(o.value)).filter((k) => on.has(k)));
  };
  if (item.options.length > SELECT) {
    const options = item.options.map((o) => ({ key: keyOf(o.value), label: o.label }));
    return <Combobox id={id} options={options} selected={items} multiple onPick={toggle} describedBy={describedBy} invalid={invalid} />;
  }
  return (
    <div role="group" aria-labelledby={labelId} aria-describedby={describedBy} className="flex flex-col gap-3">
      {item.options.map((o, i) => {
        const key = keyOf(o.value);
        const box = `${id}-${i}`;
        return (
          <div key={key} className="flex items-center gap-3">
            <Checkbox id={box} checked={items.includes(key)} aria-invalid={invalid || undefined} onCheckedChange={() => toggle(key)} />
            <Label htmlFor={box} className="font-normal">
              {o.label}
            </Label>
          </div>
        );
      })}
    </div>
  );
}
