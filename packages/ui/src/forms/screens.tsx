// The screens of nested objects (docs/ui.md §8.5): a model with lists or models in it, and a
// list's larger item, opens as the next screen, with a back button and its name as the title.
// The drafts stay in the form, so going back keeps them, and Save saves the whole form from any
// screen.
import { ArrowLeftIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { useFormContext, useWatch, type FieldValues } from "react-hook-form";
import type { FormNode, ObjectNode, Slot } from "../wire.gen";
import { IconButton } from "../components/shelter/IconButton";
import { holds, useForms, type Screen } from "./context";
import { kindOf, resolve, type KindContext, type SlotDraft } from "./draft";
import { ItemHead } from "./kinds/itemhead";
import { itemScreen } from "./kinds/items";
import {
  indexIn,
  itemPath,
  mapRows,
  variantPath,
  variantsTo,
} from "./kinds/shape";
import { Fields } from "./layout";
import { join, keyOf } from "./slot";

/** A slot's draft at a path, if the form has one there. */
export type Look = (path: string) => SlotDraft | undefined;

type ScreenOf = (
  node: ObjectNode,
  ancestors: readonly string[],
) => Screen | null;

/** The screens on the way to the field at `target`, outermost first, through objects, list
 * items, map rows, tuple items and union variants. A slot edited as JSON holds its fields
 * itself. */
export function screensTo(
  slots: readonly Slot[],
  target: string,
  ctx: KindContext,
  look: Look,
): Screen[] {
  const screens: Screen[] = [];
  const visit = (
    node: FormNode,
    path: string,
    label: string,
    ancestors: readonly string[],
    screen: ScreenOf,
  ) => {
    const draft = look(path);
    if (path === target || !draft || draft.json !== null) return;
    const inner = [...ancestors, path];
    const resolved = resolve(node, ctx.defs);
    if (resolved.kind === "object") {
      const shown = screen(resolved, inner);
      if (shown) screens.push(shown);
      visitSlots(resolved.fields, join(path, "draft"), inner);
    } else if (resolved.kind === "list" || resolved.kind === "map") {
      const index = indexIn(path, target);
      if (index === null) return;
      const at = itemPath(path, index);
      const list =
        resolved.kind === "map" ? mapRows(resolved, ctx.t) : resolved;
      visit(list.item, at, label, inner, () =>
        itemScreen(list, path, index, label, inner, look(at), ctx),
      );
    } else if (resolved.kind === "tuple") {
      const index = indexIn(path, target);
      const item = index === null ? undefined : resolved.items[index];
      if (!item || index === null) return;
      const at = itemPath(path, index);
      const title = item.label ?? ctx.t("form.itemN", { n: index + 1 });
      visit(item, at, title, inner, (node, ancestors) =>
        kindOf(ctx.kinds, node).opens?.(node)
          ? { path: at, title, node, ancestors }
          : null,
      );
    } else if (resolved.kind === "union") {
      // The variant is drawn in place, so it opens no screen of its own.
      const variant = variantsTo(target).find((v) => v.path === path);
      const node = variant && resolved.variants[variant.index]?.node;
      if (node)
        visit(node, variantPath(path, variant.index), label, inner, () => null);
    }
  };
  const visitSlots = (
    slots: readonly Slot[],
    base: string,
    ancestors: readonly string[],
  ) => {
    const slot = slots.find((s) => holds(join(base, keyOf(s.name)), target));
    if (!slot) return;
    const path = join(base, keyOf(slot.name));
    const label = slot.node.label ?? slot.name;
    visit(slot.node, path, label, ancestors, (node, inner) =>
      kindOf(ctx.kinds, node).opens?.(node)
        ? { path, title: node.label ?? slot.name, node, ancestors: inner }
        : null,
    );
  };
  visitSlots(slots, "", []);
  return screens;
}

/** A nested object's fields. Below a slot without a value of its own, they show its default. */
export function ScreenBody({ screen }: { screen: Screen }) {
  const { control } = useFormContext<FieldValues>();
  const states = useWatch({
    control,
    name: screen.ancestors.map((path) => `${path}.state`),
  }) as string[];
  const scope = {
    path: join(screen.path, "draft"),
    ancestors: screen.ancestors,
    inherited: states.some((state) => state !== "value"),
  };
  return (
    <>
      {screen.item ? <ItemHead screen={screen} item={screen.item} /> : null}
      {screen.node.help ? (
        <p className="text-sm text-muted-foreground">{screen.node.help}</p>
      ) : null}
      <Fields slots={screen.node.fields} scope={scope} />
    </>
  );
}

/** A screen's back button and title, drawn by the form itself outside a FormDialog. The button
 * takes the focus when a screen opens (`opened` passes `focused`), not when a failed save
 * reveals one. */
export function ScreenHead({
  title,
  back,
  opened,
  focused,
}: {
  title: string;
  back(): void;
  opened: number;
  focused: { current: number };
}) {
  const { t } = useForms();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (opened === focused.current) return;
    focused.current = opened;
    button.current?.focus();
  }, [opened, focused]);
  return (
    <div className="-ml-2 flex min-w-0 items-center gap-1">
      <IconButton
        ref={button}
        icon={ArrowLeftIcon}
        label={t("action.back")}
        onClick={back}
      />
      <h2 className="min-w-0 truncate text-base font-semibold">{title}</h2>
    </div>
  );
}
