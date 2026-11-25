// An object's fields in one column (docs/ui.md §8.5): loose fields first, then each group under
// its heading, collapsed groups last.
import { CaretDownIcon } from "@phosphor-icons/react";
import { Fragment, useId, useState } from "react";
import {
  useFormContext,
  useFormState,
  useWatch,
  type FieldValues,
} from "react-hook-form";
import type { FormNode, FormSpec, Slot, SlotGroup } from "../wire.gen";
import { FOCUS_RING } from "../components/shelter/focus";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../components/ui/collapsible";
import { FieldSeparator } from "../components/ui/field";
import { cn } from "../lib/utils";
import { holds, useForms, useReveal } from "./context";
import { kindOf, resolve, type Scope, type SlotDraft } from "./draft";
import { Field } from "./field";
import { isItems, itemPath, mapRows, variantPath } from "./kinds/shape";
import type { Look } from "./screens";
import { changed, join, keyOf } from "./slot";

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
    const section = groups.get(slot.group.title) ?? {
      group: slot.group,
      slots: [],
    };
    groups.set(slot.group.title, section);
    section.slots.push(slot);
  }
  const grouped = [...groups.values()];
  return [
    loose,
    ...grouped.filter((s) => !s.group?.collapsed),
    ...grouped.filter((s) => s.group?.collapsed),
  ].filter((s) => s.slots.length);
}

/** How the field at a path is wrong: its own error, one inside it, or none. */
export type Wrong = (path: string) => "own" | "inside" | null;

/** The first field with an error, in the order the fields show; an object's own error comes
 * before its fields', and a list's items come in their order. */
export function firstError(
  slots: readonly Slot[],
  base: string,
  wrong: Wrong,
  defs: FormSpec["defs"],
  look: Look,
): string | null {
  for (const slot of sections(slots).flatMap((section) => section.slots)) {
    const found = errorIn(
      slot.node,
      join(base, keyOf(slot.name)),
      wrong,
      defs,
      look,
    );
    if (found) return found;
  }
  return null;
}

function errorIn(
  node: FormNode,
  path: string,
  wrong: Wrong,
  defs: FormSpec["defs"],
  look: Look,
): string | null {
  const how = wrong(path);
  if (how !== "inside") return how === "own" ? path : null;
  const inner = resolve(node, defs);
  if (inner.kind === "object")
    return (
      firstError(inner.fields, join(path, "draft"), wrong, defs, look) ?? path
    );
  const draft = look(path)?.draft;
  const items = draft !== undefined && isItems(draft) ? draft : [];
  const itemOf = (i: number) =>
    inner.kind === "list"
      ? inner.item
      : inner.kind === "map"
        ? mapRows(inner).item
        : inner.kind === "tuple"
          ? inner.items[i]
          : undefined;
  const children: [FormNode | undefined, string][] =
    inner.kind === "union"
      ? inner.variants.map((v, i) => [v.node, variantPath(path, i)])
      : items.map((_, i) => [itemOf(i), itemPath(path, i)]);
  for (const [node, at] of children) {
    const found = node && errorIn(node, at, wrong, defs, look);
    if (found) return found;
  }
  return path;
}

/** The fields of one object, in sections. */
export function Fields({
  slots,
  scope,
}: {
  slots: readonly Slot[];
  scope: Scope;
}) {
  const { kinds } = useForms();
  const shown = slots.filter(
    (slot) => kindOf(kinds, slot.node).layout(slot.node) !== "hidden",
  );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {sections(shown).map((section, i) => (
        <Fragment key={section.group?.title ?? ""}>
          {i > 0 ? <FieldSeparator /> : null}
          {section.group?.collapsed ? (
            <CollapsedGroup
              title={section.group.title}
              slots={section.slots}
              scope={scope}
            />
          ) : (
            <Group
              title={section.group?.title ?? null}
              slots={section.slots}
              scope={scope}
            />
          )}
        </Fragment>
      ))}
    </div>
  );
}

function Group({
  title,
  slots,
  scope,
}: {
  title: string | null;
  slots: readonly Slot[];
  scope: Scope;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={title ? id : undefined}
      className="flex min-w-0 flex-col gap-6"
    >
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
function CollapsedGroup({
  title,
  slots,
  scope,
}: {
  title: string;
  slots: readonly Slot[];
  scope: Scope;
}) {
  const { t, kinds } = useForms();
  const reveal = useReveal();
  const { control, getFieldState } = useFormContext<FieldValues>();
  const paths = slots.map((slot) => join(scope.path, keyOf(slot.name)));
  // A group drawn as the one around it opens holds the error that has yet to take the focus.
  const [open, setOpen] = useState(
    () =>
      reveal.focused.current !== reveal.count &&
      paths.some((path) => holds(path, reveal.target)),
  );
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
  const wrong = paths.filter(
    (path) => getFieldState(path, formState).invalid,
  ).length;
  const closed = [
    count > 0 ? t("form.changed", { count }) : null,
    wrong > 0 ? t("form.wrong", { count: wrong }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex min-w-0 flex-col gap-6"
    >
      <CollapsibleTrigger
        className={cn(
          "flex w-full items-center gap-2 rounded-sm text-left text-sm font-semibold",
          FOCUS_RING,
        )}
      >
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {!open && closed ? (
          <span
            className={cn(
              "font-normal",
              wrong > 0 ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {closed}
          </span>
        ) : null}
        <CaretDownIcon
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex min-w-0 flex-col gap-6">
        {slots.map((slot) => (
          <Field key={slot.name} slot={slot} scope={scope} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}
