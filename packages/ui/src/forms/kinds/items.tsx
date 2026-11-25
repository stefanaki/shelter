// A list's items (docs/ui.md §8.5). A small model, or an item drawn as one field, is a row of
// inputs with a remove button. A larger model is a row of a List that opens its screen, whose
// menu (kinds/itemhead.tsx) moves, copies or removes it; the List's last row adds one.
import { PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { useEffect, useRef, type ReactNode } from "react";
import {
  useFormContext,
  useFormState,
  useWatch,
  type Control,
  type FieldValues,
} from "react-hook-form";
import type { ListNode, ObjectNode } from "../../wire.gen";
import { IconButton } from "../../components/shelter/IconButton";
import { List, ListRow } from "../../components/shelter/List";
import { Button } from "../../components/ui/button";
import { FieldError } from "../../components/ui/field";
import { cn } from "../../lib/utils";
import { useForms, useScreens, type Screen, type ScreenItem } from "../context";
import {
  isRecord,
  kindOf,
  resolve,
  type Drafts,
  type KindContext,
  type Scope,
  type SdkT,
  type SlotDraft,
  type WidgetProps,
} from "../draft";
import { countErrors, Field, focusIn, useFocusOn } from "../field";
import { keyOf, type Values } from "../slot";
import { summary } from "./object";
import { itemOpens, itemPath, itemSlot } from "./shape";

/** The field that names a larger item: its first required text field. */
const titleField = (node: ObjectNode) =>
  node.fields.find((s) => s.required && s.node.kind === "text") ?? null;

const titleOf = (text: unknown, index: number, t: SdkT) =>
  typeof text === "string" && text.trim()
    ? text.trim()
    : t("form.itemN", { n: index + 1 });

/** A larger item's title: its title field, else its place ("Item 3"). `field` names that
 * field, which its summary leaves out. */
export function itemTitle(
  node: ObjectNode,
  draft: SlotDraft | undefined,
  index: number,
  t: SdkT,
): { title: string; field: string | null } {
  const slot = titleField(node);
  const drafts = draft && isRecord(draft.draft) ? (draft.draft as Drafts) : {};
  return {
    title: titleOf(
      slot ? drafts[keyOf(slot.name)]?.draft : undefined,
      index,
      t,
    ),
    field: slot?.name ?? null,
  };
}

/** The title of the screen on top; a list item's follows its title field as it is typed. */
export function useScreenTitle(
  screen: Screen | null,
  control: Control<Drafts, unknown, Values>,
  t: SdkT,
): string | null {
  const field = screen?.item ? titleField(screen.node) : null;
  const name = `${screen?.path ?? ""}.draft.${keyOf(field?.name ?? "")}.draft`;
  // Typed as any slot's draft; this one is a text's.
  const text = useWatch({
    control,
    name: name as `${string}.draft`,
    disabled: !field,
  }) as unknown;
  if (!screen) return null;
  return screen.item ? titleOf(text, screen.item.index, t) : screen.title;
}

/** The screen of the item at `index` of the list at `list`; null when the item is drawn in its
 * row. `ancestors` holds the list's slots, the list's own last. */
export function itemScreen(
  node: ListNode,
  list: string,
  index: number,
  label: string,
  ancestors: readonly string[],
  draft: SlotDraft | undefined,
  ctx: KindContext,
): Screen | null {
  const opens = itemOpens(node, ctx.defs);
  if (!opens) return null;
  const path = itemPath(list, index);
  const item: ScreenItem = { list, node, index, label };
  return {
    path,
    title: itemTitle(opens, draft, index, ctx.t).title,
    node: opens,
    ancestors: [...ancestors, path],
    item,
  };
}

type ItemsProps = WidgetProps<
  ListNode,
  readonly string[] | readonly SlotDraft[]
> & { items: readonly SlotDraft[] };

export function ItemsWidget({
  node,
  items,
  onChange,
  label,
  labelId,
  describedBy,
  inner,
}: ItemsProps) {
  const ctx = useForms();
  const { t, defs, kinds } = ctx;
  const screens = useScreens();
  const box = useRef<HTMLDivElement>(null);
  const added = useRef<number | null>(null);
  const lost = useRef(false);
  const opens = itemOpens(node, defs);
  // The list's own slot holds its items.
  const list = inner.ancestors.at(-1) ?? "";
  const full = node.max_items !== null && items.length >= node.max_items;
  const remove = (index: number) => {
    // The last row's remove button goes with it; the rest move up under the focus.
    lost.current = index === items.length - 1;
    onChange(items.filter((_, i) => i !== index));
  };
  const add = () => {
    // A ref's blank level is drafted when its screen opens.
    const item = opens ? node.item : resolve(node.item, defs);
    const index = items.length;
    onChange([
      ...items,
      {
        state: "value",
        draft: kindOf(kinds, item).blank(item, ctx),
        json: null,
      },
    ]);
    const screen = itemScreen(
      node,
      list,
      index,
      label,
      inner.ancestors,
      undefined,
      ctx,
    );
    if (screen) screens.open(screen);
    else added.current = index;
  };
  useEffect(() => {
    // A row added takes the focus; with the last row removed, the row before it or Add does.
    if (added.current !== null)
      focusIn(ownRows(box.current)[added.current] ?? null);
    else if (lost.current) focusLast(box.current, !!opens);
    added.current = null;
    lost.current = false;
  }, [items.length]);

  const rows = items.map((_, index) => {
    const props = {
      node,
      index,
      list,
      label,
      inner,
      onRemove: () => remove(index),
    };
    return opens ? (
      <ItemRow
        key={index}
        {...props}
        opens={opens}
        row={() => rowButton(box.current, index)}
      />
    ) : (
      <InlineItem key={index} {...props} />
    );
  });
  const addLabel = t("form.add");
  if (opens) {
    return (
      <div ref={box} className="min-w-0">
        <List label={label}>
          {rows}
          <li className="p-1.5">
            <Button
              type="button"
              variant="ghost"
              className="w-full justify-start px-1.5 font-normal"
              disabled={full}
              aria-describedby={describedBy}
              data-add
              onClick={add}
            >
              <PlusIcon aria-hidden />
              {addLabel}
            </Button>
          </li>
        </List>
      </div>
    );
  }
  return (
    <div
      ref={box}
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      className="flex min-w-0 flex-col gap-4"
    >
      {rows}
      <div
        className={cn(resolve(node.item, defs).kind === "object" && STACKED)}
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={full}
          data-add
          onClick={add}
        >
          <PlusIcon aria-hidden />
          {addLabel}
        </Button>
      </div>
    </div>
  );
}

/** Focuses the last row's remove button (else its first button), or Add when no row is left. */
function focusLast(box: HTMLElement | null, list: boolean) {
  if (!box) return;
  // In a List, the last row is Add's.
  const rows = list
    ? [...box.querySelectorAll<HTMLElement>(":scope > ul > li")].slice(0, -1)
    : ownRows(box);
  const last = rows.at(-1);
  const remove =
    last &&
    [...last.querySelectorAll<HTMLElement>("[data-remove]")].find(
      (button) => rowOf(button) === last,
    );
  (
    remove ??
    last?.querySelector<HTMLElement>("button") ??
    box.querySelector<HTMLElement>(
      ":scope > div > [data-add], :scope > ul > li > [data-add]",
    )
  )?.focus();
}

/** The rows of inputs of this list, not of a list inside one of its items. */
const ownRows = (box: HTMLElement | null) => [
  ...(box?.querySelectorAll<HTMLElement>(":scope > [data-item]") ?? []),
];

/** The row of inputs, or the List row, that holds `el`. */
const rowOf = (el: HTMLElement) => el.closest("[data-item], li");

/** A model's fields stack on a phone: a rule sets each item, and the add button, apart. */
const STACKED =
  "max-md:border-t max-md:pt-4 max-md:first:border-t-0 max-md:first:pt-0";

const rowButton = (box: HTMLElement | null, index: number) =>
  box?.querySelectorAll(":scope > ul > li")[index]?.querySelector("button") ??
  null;

interface ItemProps {
  node: ListNode;
  index: number;
  list: string;
  label: string;
  inner: Scope;
  onRemove(): void;
}

/** A larger item: its title, its summary, its own error and the count of those inside, and a
 * chevron that opens its screen. One stored in a shape the model cannot hold has no screen: it
 * is kept as it is, and the list's JSON edits it. */
function ItemRow({
  node,
  index,
  list,
  label,
  inner,
  opens,
  row,
  onRemove,
}: ItemProps & { opens: ObjectNode; row(): HTMLElement | null }) {
  const ctx = useForms();
  const { t } = ctx;
  const screens = useScreens();
  const path = itemPath(list, index);
  const { control, getFieldState } = useFormContext<FieldValues>();
  const draft = useWatch({ control, name: path }) as SlotDraft | undefined;
  const formState = useFormState({ control, name: `${path}.draft` });
  useFocusOn(path, () => row()?.focus());
  const error = getFieldState(`${path}.draft`, formState).error;
  const wrong = countErrors(error);
  const errors = [
    error?.message ? (
      <span key="own" className="text-destructive">
        {error.message}
      </span>
    ) : null,
    wrong ? (
      <span key="wrong" className="text-destructive">
        {t("form.wrong", { count: wrong })}
      </span>
    ) : null,
  ];
  if (draft?.json != null) {
    const actions = (
      <IconButton
        icon={TrashIcon}
        label={t("form.removeItem", { n: index + 1 })}
        data-remove
        onClick={onRemove}
      />
    );
    return (
      <ListRow
        title={t("form.itemN", { n: index + 1 })}
        meta={[<span key="misfit">{t("form.misfitItem")}</span>, ...errors]}
        actions={actions}
      />
    );
  }
  const { title, field } = itemTitle(opens, draft, index, t);
  const meta: ReactNode[] = [
    <span key="summary">
      {draft?.state === "null"
        ? t("form.none")
        : summary(opens, (draft?.draft ?? {}) as Drafts, field)}
    </span>,
    ...errors,
  ];
  const open = () => {
    const screen = itemScreen(
      node,
      list,
      index,
      label,
      inner.ancestors,
      draft,
      ctx,
    );
    if (screen) screens.open(screen);
  };
  return <ListRow title={title} meta={meta} onOpen={open} />;
}

/** An item in a row of inputs: a small model's fields side by side from `md`, or the item as one
 * field; a remove button at the end. */
function InlineItem({ node, index, list, inner, onRemove }: ItemProps) {
  const { t, defs, kinds } = useForms();
  const path = itemPath(list, index);
  const { control, getFieldState } = useFormContext<FieldValues>();
  const draft = useWatch({ control, name: path }) as SlotDraft | undefined;
  const formState = useFormState({ control, name: `${path}.draft` });
  const box = useRef<HTMLDivElement>(null);
  const name = t("form.itemN", { n: index + 1 });
  const target = resolve(node.item, defs);
  const model =
    target.kind === "object" && draft?.json === null ? target : null;
  // An item drawn as one field takes the focus itself.
  useFocusOn(model ? path : "", () => focusIn(box.current));
  if (!draft) return null;
  const remove = (
    <IconButton
      icon={TrashIcon}
      label={t("form.removeItem", { n: index + 1 })}
      data-remove
      onClick={onRemove}
    />
  );
  if (model) {
    const scope = {
      path: `${path}.draft`,
      ancestors: [...inner.ancestors, path],
      inherited: inner.inherited || draft.state !== "value",
    };
    const error = getFieldState(`${path}.draft`, formState).error?.message;
    const shown = model.fields.filter(
      (slot) => kindOf(kinds, slot.node).layout(slot.node) !== "hidden",
    );
    return (
      <div
        ref={box}
        data-item
        role="group"
        aria-label={name}
        className={cn("flex min-w-0 flex-col gap-2", STACKED)}
      >
        <div className="flex min-w-0 flex-col gap-4 md:flex-row md:items-start">
          {shown.map((slot) => (
            <div key={slot.name} className="min-w-0 md:flex-1">
              <Field slot={slot} scope={scope} />
            </div>
          ))}
          <div className="-mt-2 flex justify-end md:mt-6.5">{remove}</div>
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
      </div>
    );
  }
  return (
    <div data-item className="flex min-w-0 items-start gap-2">
      <div className="min-w-0 flex-1">
        <Field slot={itemSlot(node, name)} scope={inner} at={path} />
      </div>
      <div className="mt-6.5">{remove}</div>
    </div>
  );
}
