// An object's fields in one column (docs/ui.md §8.5): loose fields first, then each group under
// its heading, collapsed groups last. A field is its label, its control, then one muted line
// with the help and the limits, which an error replaces.
import { ArrowCounterClockwiseIcon, CaretDownIcon } from "@phosphor-icons/react";
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useFormContext, useFormState, useWatch, type FieldValues } from "react-hook-form";
import type { FormNode, JsonValue, Slot, SlotGroup } from "../api.gen";
import { FOCUS_RING } from "../components/shelter/focus";
import { IconButton } from "../components/shelter/IconButton";
import { Badge } from "../components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../components/ui/collapsible";
import { Field as FieldBox, FieldContent, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSeparator, FieldSet } from "../components/ui/field";
import { cn } from "../lib/utils";
import { holds, useForms, useReveal } from "./context";
import { kindOf, type Draft, type Scope, type SdkT, type SlotDraft } from "./draft";
import { JsonEditor } from "./kinds/json";
import { changed, edited, join, keyOf, unset } from "./slot";

interface Section {
  group: SlotGroup | null;
  slots: Slot[];
}

function sections(slots: readonly Slot[]): Section[] {
  const loose: Section = { group: null, slots: [] };
  const groups = new Map<string, Section>();
  for (const slot of slots) {
    if (!slot.group) {
      loose.slots.push(slot);
      continue;
    }
    const section = groups.get(slot.group.title) ?? { group: slot.group, slots: [] };
    groups.set(slot.group.title, section);
    section.slots.push(slot);
  }
  const grouped = [...groups.values()];
  return [loose, ...grouped.filter((s) => !s.group?.collapsed), ...grouped.filter((s) => s.group?.collapsed)].filter((s) => s.slots.length);
}

/** How the field at a path is wrong: its own error, one inside it, or none. */
export type Wrong = (path: string) => "own" | "inside" | null;

/** The first field with an error, in the order the fields show; an object's own error comes
 * before its fields'. */
export function firstError(slots: readonly Slot[], base: string, wrong: Wrong): string | null {
  for (const slot of sections(slots).flatMap((section) => section.slots)) {
    const path = join(base, keyOf(slot.name));
    const how = wrong(path);
    if (how === "own") return path;
    if (how === "inside") return slot.node.kind === "object" ? (firstError(slot.node.fields, join(path, "draft"), wrong) ?? path) : path;
  }
  return null;
}

/** The fields of one object, in sections. */
export function Fields({ slots, scope }: { slots: readonly Slot[]; scope: Scope }) {
  const { kinds } = useForms();
  const shown = slots.filter((slot) => kindOf(kinds, slot.node).layout(slot.node) !== "hidden");
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {sections(shown).map((section, i) => (
        <Fragment key={section.group?.title ?? ""}>
          {i > 0 ? <FieldSeparator /> : null}
          {section.group?.collapsed ? (
            <CollapsedGroup title={section.group.title} slots={section.slots} scope={scope} />
          ) : (
            <Group title={section.group?.title ?? null} slots={section.slots} scope={scope} />
          )}
        </Fragment>
      ))}
    </div>
  );
}

function Group({ title, slots, scope }: { title: string | null; slots: readonly Slot[]; scope: Scope }) {
  const id = useId();
  return (
    <section aria-labelledby={title ? id : undefined} className="flex min-w-0 flex-col gap-6">
      {title ? (
        <h3 id={id} className="text-sm font-semibold">
          {title}
        </h3>
      ) : null}
      {slots.map((slot) => (
        <Field key={slot.name} slot={slot} scope={scope} />
      ))}
    </section>
  );
}

/** A heading row that opens in place; closed, it counts the fields that have a value of their
 * own and a default to go back to, and the fields that are wrong. A failed save opens it when
 * it hides the first error. */
function CollapsedGroup({ title, slots, scope }: { title: string; slots: readonly Slot[]; scope: Scope }) {
  const { t, kinds } = useForms();
  const reveal = useReveal();
  const { control, getFieldState } = useFormContext<FieldValues>();
  const paths = slots.map((slot) => join(scope.path, keyOf(slot.name)));
  // A group drawn as the one around it opens holds the error that has yet to take the focus.
  const [open, setOpen] = useState(() => reveal.focused.current !== reveal.count && paths.some((path) => holds(path, reveal.target)));
  const [seen, setSeen] = useState(reveal.count);
  const drafts = useWatch({ control, name: paths }) as SlotDraft[];
  const formState = useFormState({ control, name: paths });
  if (seen !== reveal.count) {
    // Opened while drawing, so the field is there to take the focus once this render commits.
    setSeen(reveal.count);
    if (paths.some((path) => holds(path, reveal.target))) setOpen(true);
  }
  const count = slots.filter((slot, i) => {
    const draft = drafts[i];
    if (!draft) return false;
    const own = kindOf(kinds, slot.node).ownState;
    return own ? own.changed(draft.draft, draft.state) : changed(slot, draft);
  }).length;
  const wrong = paths.filter((path) => getFieldState(path, formState).invalid).length;
  const closed = [count > 0 ? t("form.changed", { count }) : null, wrong > 0 ? t("form.wrong", { count: wrong }) : null].filter(Boolean).join(" · ");
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex min-w-0 flex-col gap-6">
      <CollapsibleTrigger className={cn("flex w-full items-center gap-2 rounded-sm text-left text-sm font-semibold", FOCUS_RING)}>
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {!open && closed ? <span className={cn("font-normal", wrong > 0 ? "text-destructive" : "text-muted-foreground")}>{closed}</span> : null}
        <CaretDownIcon aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex min-w-0 flex-col gap-6">
        {slots.map((slot) => (
          <Field key={slot.name} slot={slot} scope={scope} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

function defaultText(node: FormNode, value: JsonValue | undefined, t: SdkT): string | null {
  // A choice's default reads as its option's label.
  const option = node.kind === "choice" ? node.options.find((o) => o.value === value) : undefined;
  if (option) return t("form.defaultIs", { value: option.label });
  if (typeof value === "boolean") return t("form.defaultIs", { value: t(value ? "form.on" : "form.off") });
  if (typeof value === "number" || (typeof value === "string" && value !== "")) return t("form.defaultIs", { value });
  return null;
}

/** One slot: its label row, its widget (or its stored value as JSON) and its muted line. */
export function Field({ slot, scope }: { slot: Slot; scope: Scope }) {
  const ctx = useForms();
  const { t, kinds } = ctx;
  const path = join(scope.path, keyOf(slot.name));
  const { control, setValue, getValues, getFieldState, setError, trigger, clearErrors } = useFormContext<FieldValues>();
  const draft = useWatch({ control, name: path }) as SlotDraft;
  const formState = useFormState({ control, name: `${path}.draft` });
  const reveal = useReveal();
  const box = useRef<HTMLDivElement & HTMLFieldSetElement>(null);
  const id = useId();
  const labelId = `${id}-label`;
  const node = slot.node;
  const kind = kindOf(kinds, node);

  const error = getFieldState(`${path}.draft`, formState).error?.message;
  const update = (next: SlotDraft) => {
    setValue(path, next, { shouldDirty: true });
    // An edit inside an unset or null object gives that object a value.
    for (const above of scope.ancestors) {
      if (getValues(`${above}.state`) !== "value") setValue(`${above}.state`, "value");
    }
    // The hub's errors on this field, the ones it holds and the objects that hold it (a
    // validator across their fields) go; the others stay.
    const above = new Set(scope.ancestors.map((a) => `${a}.draft`));
    for (const key of [...reveal.hub.keys()]) if (holds(path, key) || above.has(key)) reveal.hub.delete(key);
    const restore = () => {
      for (const [key, message] of reveal.hub) if (!getFieldState(key).error) setError(key, { type: "hub", message });
    };
    if (formState.isSubmitted) void trigger().then(restore);
    else {
      // Before a save every error is the hub's.
      clearErrors();
      restore();
    }
  };
  const reset = slot.default ? () => update(unset(slot, ctx)) : null;
  const clear = node.nullable ? () => update({ state: "null", draft: draft.draft, json: null }) : null;
  const own = !scope.inherited && !kind.ownState;
  const label = node.label ?? slot.name;
  const misfit = draft.json !== null;
  const help = misfit ? t("form.misfit") : [node.help, kind.limits?.(node, t), defaultText(node, slot.default?.value, t)].filter(Boolean).join(" · ");
  const lineId = error || help ? `${id}-line` : undefined;
  const layout = misfit ? "field" : kind.layout(node, draft.draft);
  const faded = draft.state === "unset" || scope.inherited;

  useEffect(() => {
    // After a failed save the first error takes the focus once, also when its group opens.
    if (reveal.target !== path || reveal.focused.current === reveal.count) return;
    reveal.focused.current = reveal.count;
    focusIn(box.current);
  }, [reveal, path]);

  const marks = (
    <>
      {own && changed(slot, draft) ? <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-info" /> : null}
      {own && draft.state === "unset" ? <Badge variant="secondary">{t("form.default")}</Badge> : null}
      {own && changed(slot, draft) && reset ? (
        <IconButton icon={ArrowCounterClockwiseIcon} label={t("form.reset")} size="sm" className="-my-2" onClick={reset} />
      ) : null}
    </>
  );
  const line = error ? <FieldError id={lineId}>{error}</FieldError> : help ? <FieldDescription id={lineId}>{help}</FieldDescription> : null;
  const widget = misfit ? (
    <JsonEditor node={node} value={draft.json ?? ""} onChange={(json) => update({ ...draft, state: "value", json })} id={id} describedBy={lineId} invalid={!!error} />
  ) : (
    <kind.Widget
      node={node}
      draft={draft.draft}
      onChange={(next: Draft) => update(edited(slot, kind, next))}
      state={draft.state}
      reset={reset}
      clear={clear}
      fallback={slot.default}
      id={id}
      label={label}
      labelId={labelId}
      describedBy={lineId}
      invalid={!!error}
      placeholder={slot.placeholder}
      inner={{ path: join(path, "draft"), ancestors: [...scope.ancestors, path], inherited: scope.inherited || draft.state !== "value" }}
    />
  );
  const fade = (children: ReactNode) => <div className={cn("min-w-0 transition-opacity", faded && "opacity-60 focus-within:opacity-100")}>{children}</div>;

  if (layout === "section") {
    // A legend, not a heading: an object sits in a group or another object at any depth.
    return (
      <FieldSet ref={box} aria-labelledby={labelId} data-state={draft.state} data-invalid={!!error || undefined} className="min-w-0 gap-4">
        <FieldLegend variant="label" data-field-head className="mb-0 flex min-w-0 items-center gap-2 font-semibold">
          <span id={labelId} className="truncate">
            {label}
          </span>
          {marks}
        </FieldLegend>
        {line}
        {widget}
      </FieldSet>
    );
  }
  const head = (
    <div data-field-head className="flex min-w-0 items-center gap-2">
      {/* A group of controls is named by the label's id; a label for it would point at nothing. */}
      <FieldLabel id={labelId} htmlFor={layout === "group" || layout === "line" ? undefined : id} className="min-w-0">
        {label}
      </FieldLabel>
      {marks}
    </div>
  );
  if (layout === "row" || layout === "line") {
    return (
      <FieldBox ref={box} orientation="horizontal" data-state={draft.state} data-invalid={!!error || undefined}>
        <FieldContent className="min-w-0">
          {head}
          {line}
        </FieldContent>
        {fade(widget)}
      </FieldBox>
    );
  }
  return (
    <FieldBox ref={box} data-state={draft.state} data-invalid={!!error || undefined} className="min-w-0 gap-2">
      {head}
      {fade(widget)}
      {line}
    </FieldBox>
  );
}

const FOCUSABLE = "input, textarea, button, [tabindex]:not([tabindex='-1'])";

/** The control that is marked wrong, else the field's first control (not its reset button). */
function focusIn(box: HTMLElement | null) {
  const wrong = box?.querySelector<HTMLElement>('[aria-invalid="true"]');
  const first = [...(box?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].find((el) => !el.closest("[data-field-head]"));
  (wrong ?? first)?.focus();
}
