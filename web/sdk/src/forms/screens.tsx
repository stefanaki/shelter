// The screens of nested objects (docs/ui.md §8.5): a model with lists or models in it opens as
// the next screen, with a back button and its name as the title. The drafts stay in the form,
// so going back keeps them, and Save saves the whole form from any screen.
import { ArrowLeftIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { useFormContext, useWatch, type FieldValues } from "react-hook-form";
import type { Slot } from "../api.gen";
import { IconButton } from "../components/shelter/IconButton";
import { holds, useForms, type Screen } from "./context";
import { kindOf, resolve, type KindContext } from "./draft";
import { Fields } from "./layout";
import { join, keyOf } from "./slot";

/** The screens on the way to the field at `target`, outermost first. A slot edited as JSON
 * holds its fields itself. */
export function screensTo(slots: readonly Slot[], target: string, ctx: KindContext, json: (path: string) => boolean): Screen[] {
  const screens: Screen[] = [];
  const ancestors: string[] = [];
  let base = "";
  for (;;) {
    const slot = slots.find((s) => holds(join(base, keyOf(s.name)), target));
    if (!slot) return screens;
    const path = join(base, keyOf(slot.name));
    const node = resolve(slot.node, ctx.defs);
    if (path === target || json(path) || node.kind !== "object") return screens;
    ancestors.push(path);
    const opens = kindOf(ctx.kinds, node).opens?.(node);
    if (opens) screens.push({ path, title: node.label ?? slot.name, node: opens, ancestors: [...ancestors] });
    slots = node.fields;
    base = join(path, "draft");
  }
}

/** A nested object's fields. Below a slot without a value of its own, they show its default. */
export function ScreenBody({ screen }: { screen: Screen }) {
  const { control } = useFormContext<FieldValues>();
  const states = useWatch({ control, name: screen.ancestors.map((path) => `${path}.state`) }) as string[];
  const scope = { path: join(screen.path, "draft"), ancestors: screen.ancestors, inherited: states.some((state) => state !== "value") };
  return (
    <>
      {screen.node.help ? <p className="text-sm text-muted-foreground">{screen.node.help}</p> : null}
      <Fields slots={screen.node.fields} scope={scope} />
    </>
  );
}

/** A screen's back button and title, drawn by the form itself outside a FormDialog. The button
 * takes the focus when a screen opens (`opened` passes `focused`), not when a failed save
 * reveals one. */
export function ScreenHead({ title, back, opened, focused }: { title: string; back(): void; opened: number; focused: { current: number } }) {
  const { t } = useForms();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (opened === focused.current) return;
    focused.current = opened;
    button.current?.focus();
  }, [opened, focused]);
  return (
    <div className="-ml-2 flex min-w-0 items-center gap-1">
      <IconButton ref={button} icon={ArrowLeftIcon} label={t("action.back")} onClick={back} />
      <h2 className="min-w-0 truncate text-base font-semibold">{title}</h2>
    </div>
  );
}
