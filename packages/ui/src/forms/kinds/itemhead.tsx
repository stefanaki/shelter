// The top of a list item's screen (docs/ui.md §8.5): its place in the list, its menu, and its
// own error.
import {
  useFormContext,
  useFormState,
  useWatch,
  type FieldValues,
} from "react-hook-form";
import { FieldError } from "../../components/ui/field";
import { useForms, useScreens, type Screen, type ScreenItem } from "../context";
import type { SlotDraft } from "../draft";
import { useUpdate } from "../field";
import { FieldMenu, type MenuItem } from "../menu";
import { itemScreen, itemTitle } from "./items";
import { isItems, itemPath } from "./shape";

/** The top of a list item's screen: its place in the list, and its menu to move it up or down,
 * copy it or remove it (and None for a nullable item); then its own error. */
export function ItemHead({
  screen,
  item,
}: {
  screen: Screen;
  item: ScreenItem;
}) {
  const ctx = useForms();
  const { t } = ctx;
  const screens = useScreens();
  const { control, getValues, getFieldState } = useFormContext<FieldValues>();
  const listDraft = useWatch({ control, name: item.list }) as SlotDraft;
  const draft = useWatch({ control, name: screen.path }) as
    SlotDraft | undefined;
  const formState = useFormState({ control, name: `${screen.path}.draft` });
  // The list's slots, the list's own last; then the slots that hold the list.
  const outer = screen.ancestors.slice(0, -1);
  const update = useUpdate(item.list, outer.slice(0, -1));
  const updateItem = useUpdate(screen.path, outer);
  const items = isItems(listDraft.draft) ? listDraft.draft : [];
  const { index, node } = item;
  const error = getFieldState(`${screen.path}.draft`, formState).error?.message;

  const set = (next: SlotDraft[]) =>
    update({ state: "value", draft: next, json: null });
  const show = (to: number, key?: number) => {
    const next = itemScreen(
      node,
      item.list,
      to,
      item.label,
      outer,
      getValues(itemPath(item.list, to)) as SlotDraft,
      ctx,
    );
    if (next) screens.swap({ ...next, key });
  };
  const move = (to: number) => {
    const next = [...items];
    next.splice(to, 0, ...next.splice(index, 1));
    set(next);
    show(to, screen.key);
  };
  const actions: MenuItem[] = [
    {
      label: t("form.moveUp"),
      disabled: index === 0,
      onSelect: () => move(index - 1),
    },
    {
      label: t("form.moveDown"),
      disabled: index === items.length - 1,
      onSelect: () => move(index + 1),
    },
    {
      label: t("form.duplicate"),
      disabled: node.max_items !== null && items.length >= node.max_items,
      onSelect: () => {
        set([
          ...items.slice(0, index + 1),
          structuredClone(items[index]!),
          ...items.slice(index + 1),
        ]);
        show(index + 1);
      },
    },
    {
      label: t("form.remove"),
      onSelect: () => {
        set(items.filter((_, i) => i !== index));
        screens.swap(null);
        // Its row is gone: the list takes the focus.
        screens.closed.current = item.list;
      },
    },
  ];
  if (node.item.nullable && draft) {
    actions.push(
      draft.state === "null"
        ? {
            label: t("form.toValue"),
            onSelect: () => updateItem({ ...draft, state: "value" }),
          }
        : {
            label: t("form.toNone"),
            onSelect: () => updateItem({ ...draft, state: "null" }),
          },
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
          {t("form.position", {
            list: item.label,
            n: index + 1,
            count: items.length,
          })}
        </p>
        <FieldMenu
          label={itemTitle(screen.node, draft, index, t).title}
          items={actions}
        />
      </div>
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}
