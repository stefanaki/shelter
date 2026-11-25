// One slot of an object (docs/ui.md §8.5): its label row, its widget (or its value as JSON),
// then one muted line with the help and the limits, which an error replaces. A model with
// lists or models in it is a row that opens its own screen; a compound field has a menu.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import {
  get,
  useFormContext,
  useFormState,
  useWatch,
  type FieldValues,
} from "react-hook-form";
import type { FormNode, JsonValue, Slot } from "../wire.gen";
import { IconButton } from "../components/shelter/IconButton";
import { List, ListRow } from "../components/shelter/List";
import { Badge } from "../components/ui/badge";
import {
  Field as FieldBox,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "../components/ui/field";
import { cn } from "../lib/utils";
import { holds, useForms, useReveal, useScreens } from "./context";
import {
  kindOf,
  resolve,
  type Draft,
  type Drafts,
  type KindContext,
  type Scope,
  type SdkT,
  type SlotDraft,
} from "./draft";
import { JsonEditor } from "./kinds/json";
import { parseJson } from "./kinds/jsontext";
import { summary } from "./kinds/object";
import { FieldMenu, type MenuItem } from "./menu";
import { changed, edited, join, keyOf, soFar, staleIn, unset } from "./slot";

function defaultText(
  node: FormNode,
  value: JsonValue | undefined,
  t: SdkT,
): string | null {
  // A choice's default reads as its option's label.
  const option =
    node.kind === "choice"
      ? node.options.find((o) => o.value === value)
      : undefined;
  if (option) return t("form.defaultIs", { value: option.label });
  if (typeof value === "boolean")
    return t("form.defaultIs", { value: t(value ? "form.on" : "form.off") });
  if (typeof value === "number" || (typeof value === "string" && value !== ""))
    return t("form.defaultIs", { value });
  return null;
}

/** The value a compound slot shows as JSON: what it holds so far, or its default while unset. */
function toJson(slot: Slot, draft: SlotDraft, ctx: KindContext): string {
  const value =
    draft.state === "unset"
      ? (slot.default?.value ?? null)
      : (soFar(slot, draft, ctx) ?? null);
  return JSON.stringify(value, null, 2);
}

/** The slot back on its fields, or undefined when its JSON does not fit them. Unset, it was not
 * edited, so its draft is as it was. */
function fromJson(
  slot: Slot,
  node: FormNode,
  draft: SlotDraft,
  ctx: KindContext,
): SlotDraft | undefined {
  if (draft.state === "unset") return { ...draft, json: null };
  const parsed = parseJson(draft.json ?? "");
  if (!parsed.ok) return undefined;
  const value = parsed.value;
  if (value === null)
    return node.nullable
      ? { state: "null", draft: draft.draft, json: null }
      : undefined;
  // A key the fields lack would be lost on the way back.
  if (staleIn(node, value, ctx.defs).length) return undefined;
  const next = kindOf(ctx.kinds, slot.node).draft(slot.node, value, ctx);
  return next === undefined
    ? undefined
    : { state: "value", draft: next, json: null };
}

const isTree = (value: unknown): value is { [key: string]: unknown } =>
  typeof value === "object" && value !== null;

/** How many errors the form has inside a slot's draft. react-hook-form keeps a list's items'
 * errors in an array. */
export function countErrors(tree: unknown): number {
  if (!isTree(tree)) return 0;
  return Object.entries(tree).reduce((n, [key, value]) => {
    if (key === "ref" || !isTree(value)) return n;
    return n + (typeof value.message === "string" ? 1 : 0) + countErrors(value);
  }, 0);
}

/** Sets the slot at `path`. An edit also gives the slots that hold it (`ancestors`) a value, and
 * drops the hub's errors on it, inside it and on the objects that hold it. */
export function useUpdate(
  path: string,
  ancestors: readonly string[],
): (next: SlotDraft, edit?: boolean) => void {
  const {
    control,
    setValue,
    getValues,
    getFieldState,
    setError,
    trigger,
    clearErrors,
  } = useFormContext<FieldValues>();
  // Read while drawing, so the hook follows it.
  const { isSubmitted } = useFormState({ control, name: `${path}.draft` });
  const reveal = useReveal();
  return (next, edit = true) => {
    setValue(path, next, { shouldDirty: true });
    if (edit) {
      // An edit inside an unset or null object gives that object a value.
      for (const above of ancestors) {
        if (getValues(`${above}.state`) !== "value")
          setValue(`${above}.state`, "value");
      }
      // A validator across fields put its error on the object that holds them.
      const above = new Set(ancestors.map((a) => `${a}.draft`));
      for (const key of [...reveal.hub.keys()])
        if (holds(path, key) || above.has(key)) reveal.hub.delete(key);
    }
    const restore = () => {
      for (const [key, message] of reveal.hub)
        if (!getFieldState(key).error) setError(key, { type: "hub", message });
    };
    if (isSubmitted) void trigger().then(restore);
    else {
      // Before a save every error is the hub's.
      clearErrors();
      restore();
    }
  };
}

/** Calls `focus` when a failed save finds the field at `path` first (once per save), and when
 * the screen it opened closes. */
export function useFocusOn(path: string, focus: () => void) {
  const reveal = useReveal();
  const screens = useScreens();
  const latest = useRef(focus);
  latest.current = focus;
  useEffect(() => {
    // Also when a group or a screen that hides it opens.
    if (reveal.target !== path || reveal.focused.current === reveal.count)
      return;
    reveal.focused.current = reveal.count;
    latest.current();
  }, [reveal, path]);
  useEffect(() => {
    if (screens.closed.current !== path) return;
    screens.closed.current = null;
    latest.current();
  }, [screens, path]);
}

/** One slot: its label row, its widget (or its stored value as JSON) and its muted line. `at`
 * puts it at another path than its name gives (a list's item). */
export function Field({
  slot,
  scope,
  at,
}: {
  slot: Slot;
  scope: Scope;
  at?: string;
}) {
  const ctx = useForms();
  const { t, kinds, defs } = ctx;
  const path = at ?? join(scope.path, keyOf(slot.name));
  const { control, getFieldState } = useFormContext<FieldValues>();
  const draft = useWatch({ control, name: path }) as SlotDraft;
  const formState = useFormState({ control, name: `${path}.draft` });
  const screens = useScreens();
  const box = useRef<HTMLDivElement & HTMLFieldSetElement>(null);
  const id = useId();
  const labelId = `${id}-label`;
  const node = resolve(slot.node, defs);
  const kind = kindOf(kinds, node);

  const error = getFieldState(`${path}.draft`, formState).error?.message;
  const update = useUpdate(path, scope.ancestors);
  const reset = slot.default ? () => update(unset(slot, ctx)) : null;
  const clear = node.nullable
    ? () => update({ state: "null", draft: draft.draft, json: null })
    : null;
  const own = !scope.inherited && !kind.ownState;
  const label = node.label ?? slot.name;
  const misfit = draft.json !== null;
  const fields =
    misfit && kind.compound ? fromJson(slot, node, draft, ctx) : undefined;
  const help =
    misfit && !fields
      ? t(kind.compound ? "form.jsonOnly" : "form.misfit")
      : [
          node.help,
          kind.limits?.(node, t),
          defaultText(node, slot.default?.value, t),
        ]
          .filter(Boolean)
          .join(" · ");
  const lineId = error || help ? `${id}-line` : undefined;
  const opens = misfit ? null : (kind.opens?.(node) ?? null);
  const layout = misfit ? "field" : kind.layout(node, draft.draft);
  const faded = draft.state === "unset" || scope.inherited;

  useFocusOn(path, () => focusIn(box.current));

  // Null, or unset with null as its default: a model shows None in place of its fields.
  const none =
    draft.state === "null" ||
    (draft.state === "unset" && slot.default?.value === null);
  const menu = kind.compound ? (
    <FieldMenu
      label={label}
      items={[
        none
          ? {
              label: t("form.toValue"),
              onSelect: () => update({ ...draft, state: "value", json: null }),
            }
          : misfit
            ? {
                label: t("form.editFields"),
                disabled: !fields,
                onSelect: () =>
                  fields && update(fields, draft.state !== "unset"),
              }
            : {
                label: t("form.editJson"),
                onSelect: () =>
                  update({ ...draft, json: toJson(slot, draft, ctx) }, false),
              },
        ...(clear && !none
          ? [{ label: t("form.toNone"), onSelect: clear } satisfies MenuItem]
          : []),
      ]}
    />
  ) : null;
  const marks = (
    <>
      {own && changed(slot, draft) ? (
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-info" />
      ) : null}
      {own && draft.state === "unset" ? (
        // Pulled in, so a label row is as tall with the badge as without it (a row of inputs).
        <Badge variant="secondary" className="-my-0.5">
          {t("form.default")}
        </Badge>
      ) : null}
      {own && changed(slot, draft) && reset ? (
        <IconButton
          icon={ArrowCounterClockwiseIcon}
          label={t("form.reset")}
          size="sm"
          className="-my-2"
          onClick={reset}
        />
      ) : null}
      {menu ? <span className="ml-auto flex">{menu}</span> : null}
    </>
  );
  const fade = (children: ReactNode) => (
    <div
      className={cn(
        "min-w-0 transition-opacity",
        faded && "opacity-60 focus-within:opacity-100",
      )}
    >
      {children}
    </div>
  );
  const line = error ? (
    <FieldError id={lineId}>{error}</FieldError>
  ) : help ? (
    <FieldDescription id={lineId}>{help}</FieldDescription>
  ) : null;

  if (opens) {
    const wrong = countErrors(get(formState.errors, `${path}.draft`));
    const meta = [
      <span key="summary">
        {none ? t("form.none") : summary(opens, draft.draft as Drafts)}
      </span>,
      wrong ? (
        <span key="wrong" className="text-destructive">
          {t("form.wrong", { count: wrong })}
        </span>
      ) : null,
    ];
    const open = () =>
      screens.open({
        path,
        title: label,
        node: opens,
        ancestors: [...scope.ancestors, path],
      });
    return (
      <div
        ref={box}
        data-state={draft.state}
        data-invalid={!!error || undefined}
        className="flex min-w-0 flex-col gap-2"
      >
        <List label={label}>
          <ListRow
            title={label}
            meta={meta}
            onOpen={open}
            describedBy={lineId}
            actions={marks}
          />
        </List>
        {line}
      </div>
    );
  }

  const widget = misfit ? (
    <JsonEditor
      node={node}
      value={draft.json ?? ""}
      onChange={(json) => update({ ...draft, state: "value", json })}
      id={id}
      describedBy={lineId}
      invalid={!!error}
    />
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
      inner={{
        path: join(path, "draft"),
        ancestors: [...scope.ancestors, path],
        inherited: scope.inherited || draft.state !== "value",
      }}
    />
  );

  if (layout === "section") {
    // A legend, not a heading: an object sits in a group or another object at any depth.
    return (
      <FieldSet
        ref={box}
        aria-labelledby={labelId}
        data-state={draft.state}
        data-invalid={!!error || undefined}
        className="min-w-0 gap-4"
      >
        <FieldLegend
          variant="label"
          data-field-head
          className="mb-0 flex min-w-0 items-center gap-2 font-semibold"
        >
          <span id={labelId} className="truncate">
            {label}
          </span>
          {marks}
        </FieldLegend>
        {line}
        {none
          ? fade(
              <p className="text-sm text-muted-foreground">{t("form.none")}</p>,
            )
          : widget}
      </FieldSet>
    );
  }
  const head = (
    <div data-field-head className="flex min-w-0 items-center gap-2">
      {/* A group of controls is named by the label's id; a label for it would point at nothing. */}
      <FieldLabel
        id={labelId}
        htmlFor={layout === "group" || layout === "line" ? undefined : id}
        className="min-w-0"
      >
        {label}
      </FieldLabel>
      {marks}
    </div>
  );
  if (layout === "row" || layout === "line") {
    return (
      <FieldBox
        ref={box}
        orientation="horizontal"
        data-state={draft.state}
        data-invalid={!!error || undefined}
      >
        <FieldContent className="min-w-0">
          {head}
          {line}
        </FieldContent>
        {fade(widget)}
      </FieldBox>
    );
  }
  return (
    <FieldBox
      ref={box}
      data-state={draft.state}
      data-invalid={!!error || undefined}
      className="min-w-0 gap-2"
    >
      {head}
      {fade(
        none && kind.compound && !misfit ? (
          <p className="text-sm text-muted-foreground">{t("form.none")}</p>
        ) : (
          widget
        ),
      )}
      {line}
    </FieldBox>
  );
}

const FOCUSABLE = "input, textarea, button, [tabindex]:not([tabindex='-1'])";

/** The control that is marked wrong, else the field's first control (not its label row's). */
export function focusIn(box: HTMLElement | null) {
  const wrong = box?.querySelector<HTMLElement>('[aria-invalid="true"]');
  const first = [...(box?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].find(
    (el) => !el.closest("[data-field-head]"),
  );
  (wrong ?? first)?.focus();
}
