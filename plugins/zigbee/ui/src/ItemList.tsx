import {
  ArrowDownIcon,
  ArrowUpIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { Button, FieldError, IconButton, useLocale } from "@shelter/sdk";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
} from "react";
import { DraftEditor } from "./DraftEditor";
import { type Draft, type Item, blankOf, lengthProblem } from "./drafts";
import { useT } from "./i18n";
import type { PartProps } from "./FieldFrame";
import { problemText } from "./settings";

type NextFocus = { key: number; on: RowFocus } | "add";

export function ItemList({
  expose,
  items,
  labelId,
  disabled,
  onChange,
  onEnter,
}: PartProps & { items: Item[]; labelId: string }) {
  const t = useT();
  const locale = useLocale();
  const rows = useRef(new Map<number, RowHandle>());
  const addButton = useRef<HTMLButtonElement>(null);
  const nextFocus = useRef<NextFocus | null>(null);
  const problemId = useId();
  useEffect(() => {
    const wanted = nextFocus.current;
    nextFocus.current = null;
    if (wanted === null) return;
    if (wanted !== "add" && rows.current.get(wanted.key)?.focus(wanted.on))
      return;
    addButton.current?.focus();
  });
  const item = expose.item_type;
  if (item == null) return null;
  const max = expose.length_max;
  const min = expose.length_min ?? 0;
  const full = max != null && items.length >= max;
  const problem = lengthProblem(expose, items.length);
  const describedBy = problem !== null ? problemId : undefined;

  const change = (next: Item[], focus: NextFocus) => {
    nextFocus.current = focus;
    onChange({ kind: "items", items: next });
  };
  const add = () => {
    const key = Math.max(-1, ...items.map((each) => each.key)) + 1;
    const next = [...items, { key, draft: blankOf(item, locale) }];
    change(next, { key, on: "field" });
  };
  const remove = (index: number) => {
    const next = items.filter((_, at) => at !== index);
    // The row that takes its place, else the one before it, else Add.
    const heir = next[index] ?? next[index - 1];
    change(next, heir === undefined ? "add" : { key: heir.key, on: "remove" });
  };
  const move = (index: number, to: number) => {
    const next = [...items];
    const [moved] = next.splice(index, 1);
    if (moved === undefined) return;
    next.splice(to, 0, moved);
    // At an end its button is off: the other one keeps the focus.
    let on: RowFocus = to < index ? "up" : "down";
    if (to === 0) on = "down";
    if (to === next.length - 1) on = "up";
    change(next, { key: moved.key, on });
  };
  const edit = (key: number, draft: Draft) =>
    onChange({
      kind: "items",
      items: items.map((other) =>
        other.key === key ? { ...other, draft } : other,
      ),
    });

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("settings.noItems")}</p>
      ) : (
        <ol
          aria-labelledby={labelId}
          aria-describedby={describedBy}
          className="flex min-w-0 flex-col gap-3"
        >
          {items.map((each, index) => {
            const name = t("settings.item", { n: index + 1 });
            return (
              <ItemRow
                key={each.key}
                ref={(handle: RowHandle | null) => {
                  if (handle !== null) rows.current.set(each.key, handle);
                  return () => {
                    rows.current.delete(each.key);
                  };
                }}
                name={name}
                number={index + 1}
                composite={item.type === "composite" || item.type === "list"}
                canMove={items.length > 1}
                first={index === 0}
                last={index === items.length - 1}
                canRemove={items.length > min}
                disabled={disabled}
                onUp={() => move(index, index - 1)}
                onDown={() => move(index, index + 1)}
                onRemove={() => remove(index)}
              >
                <DraftEditor
                  expose={item}
                  draft={each.draft}
                  label={name}
                  optional={false}
                  item
                  disabled={disabled}
                  onChange={(draft) => edit(each.key, draft)}
                  onEnter={onEnter}
                />
              </ItemRow>
            );
          })}
        </ol>
      )}
      {problem !== null && (
        <FieldError id={problemId}>{problemText(problem, null, t)}</FieldError>
      )}
      <div>
        <Button
          ref={addButton}
          type="button"
          variant="outline"
          size="sm"
          aria-describedby={describedBy}
          disabled={disabled || full}
          onClick={add}
        >
          <PlusIcon aria-hidden />
          {t("settings.add")}
        </Button>
      </div>
    </div>
  );
}

type RowFocus = "up" | "down" | "remove" | "field";

interface RowHandle {
  focus(on: RowFocus): boolean;
}

// What a field's first control may be, after its input: a stepper's button, a switch, a
// choice, a select.
const CONTROL = "button, [role=radio], [role=switch], [role=combobox]";

function ItemRow({
  ref,
  name,
  number,
  composite,
  canMove,
  first,
  last,
  canRemove,
  disabled,
  onUp,
  onDown,
  onRemove,
  children,
}: {
  ref: Ref<RowHandle>;
  name: string;
  number: number;
  composite: boolean;
  canMove: boolean;
  first: boolean;
  last: boolean;
  canRemove: boolean;
  disabled: boolean;
  onUp(): void;
  onDown(): void;
  onRemove(): void;
  children: ReactNode;
}) {
  const t = useT();
  const up = useRef<HTMLButtonElement>(null);
  const down = useRef<HTMLButtonElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({
    focus(on: RowFocus) {
      let button: HTMLButtonElement | null = null;
      if (on === "up") button = up.current;
      else if (on === "down") button = down.current;
      else if (on === "remove") button = remove.current;
      const target =
        button !== null && !button.disabled
          ? button
          : firstControl(field.current);
      target?.focus();
      return target !== null;
    },
  }));
  const buttons = (
    <div className="flex h-9 shrink-0 items-center">
      {canMove && (
        <>
          <IconButton
            ref={up}
            icon={ArrowUpIcon}
            label={t("settings.moveUp", { name })}
            size="sm"
            disabled={disabled || first}
            onClick={onUp}
          />
          <IconButton
            ref={down}
            icon={ArrowDownIcon}
            label={t("settings.moveDown", { name })}
            size="sm"
            disabled={disabled || last}
            onClick={onDown}
          />
        </>
      )}
      <IconButton
        ref={remove}
        icon={TrashIcon}
        label={t("settings.remove", { name })}
        size="sm"
        disabled={disabled || !canRemove}
        onClick={onRemove}
      />
    </div>
  );
  if (composite)
    return (
      <li className="flex min-w-0 flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex-1 text-sm font-medium" aria-hidden>
            {name}
          </span>
          {buttons}
        </div>
        <div ref={field} className="min-w-0">
          {children}
        </div>
      </li>
    );
  return (
    <li className="flex min-w-0 items-start gap-2">
      <span
        aria-hidden
        className="flex h-9 w-5 shrink-0 items-center justify-end font-mono text-xs text-muted-foreground tabular-nums"
      >
        {number}
      </span>
      <div ref={field} className="min-w-0 flex-1">
        {children}
      </div>
      {buttons}
    </li>
  );
}

function firstControl(field: HTMLElement | null): HTMLElement | null {
  if (field === null) return null;
  const input = field.querySelector<HTMLInputElement>("input[data-slot]");
  if (input !== null && !input.disabled) return input;
  const control = field.querySelector<HTMLElement>(CONTROL);
  if (control === null || control.matches(":disabled")) return null;
  return control;
}
