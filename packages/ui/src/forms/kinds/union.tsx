// A union (docs/ui.md §8.5). Plain values are one input, whose text each member tries in
// declared order. Anything else is a toggle group (a Select when long) above the picked
// variant's fields; each variant keeps its own draft.
import { useLayoutEffect, useRef } from "react";
import {
  useFormContext,
  useFormState,
  useWatch,
  type FieldValues,
} from "react-hook-form";
import { z } from "zod";
import type {
  FormNode,
  JsonValue,
  ObjectNode,
  UnionNode,
} from "../../wire.gen";
import { Choices } from "../../components/shelter/Choices";
import { FieldError } from "../../components/ui/field";
import { Input } from "../../components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { useForms } from "../context";
import {
  kindOf,
  refuse,
  resolve,
  type CheckContext,
  type Draft,
  type Drafts,
  type Kind,
  type KindContext,
  type Scope,
  type SlotDraft,
  type UnionDraft,
  type WidgetProps,
} from "../draft";
import { Field, focusIn, useFocusOn } from "../field";
import { Fields } from "../layout";
import { SuggestInput } from "../suggest";
import { fill, initial, keyOf, slotSchema, tagged } from "../slot";
import { keyOf as optionKey, TOGGLES } from "./choice";
import {
  isUnion,
  oneInput,
  pickVariant,
  variantPath,
  variantSlot,
} from "./shape";

type Parsed = { ok: true; value: JsonValue } | { ok: false; message: string };

/** The text as a member's draft; undefined when the member cannot read it. */
function memberDraft(member: FormNode, text: string): Draft | undefined {
  switch (member.kind) {
    case "text":
    case "number":
      return text;
    case "choice": {
      const option = member.options.find((o) => String(o.value) === text);
      return option ? optionKey(option.value) : undefined;
    }
    case "const":
      return String(member.value) === text ? "" : undefined;
    default:
      return undefined;
  }
}

/** A member's value as the input's text; undefined when it is not that member's. */
function memberText(member: FormNode, value: JsonValue): string | undefined {
  switch (member.kind) {
    case "text":
      return typeof value === "string" ? value : undefined;
    case "number":
      return typeof value === "number" ? String(value) : undefined;
    case "choice":
      return member.options.some((o) => o.value === value)
        ? String(value)
        : undefined;
    case "const":
      return member.value === value ? String(value) : undefined;
    default:
      return undefined;
  }
}

/** The value of the first member that takes the text, else the first member's complaint. */
function parseText(node: UnionNode, text: string, ctx: CheckContext): Parsed {
  let message: string | null = null;
  for (const variant of node.variants) {
    const member = resolve(variant.node, ctx.defs);
    const draft = memberDraft(member, text);
    if (draft === undefined) continue;
    const parsed = kindOf(ctx.kinds, member)
      .schema(member, ctx)
      .safeParse(draft);
    if (parsed.success && parsed.data !== undefined)
      return { ok: true, value: parsed.data };
    message ??= parsed.success
      ? null
      : (parsed.error.issues[0]?.message ?? null);
  }
  return { ok: false, message: message ?? ctx.t("form.option") };
}

/** The text of a stored plain value, if trying the members in order gives it back. */
function textDraft(
  node: UnionNode,
  value: JsonValue,
  ctx: KindContext,
): string | undefined {
  for (const variant of node.variants) {
    const text = memberText(resolve(variant.node, ctx.defs), value);
    if (text === undefined) continue;
    const parsed = parseText(node, text, { ...ctx, required: false });
    // "80" stored for `int | str` would come back as 80: it opens as JSON instead.
    return parsed.ok && parsed.value === value ? text : undefined;
  }
  return undefined;
}

const blanks = (node: UnionNode, ctx: KindContext): SlotDraft[] =>
  node.variants.map((_, i) => initial(variantSlot(node, i), {}, ctx));

/** The variants of a stored value: the one it picks, else the first variant that is not a
 * model and takes it. */
function variantsDraft(
  node: UnionNode,
  value: JsonValue,
  ctx: KindContext,
): UnionDraft | undefined {
  const picked = pickVariant(node, value, ctx.defs);
  // A model drafts any object, dropping what it lacks: an object no model fits opens as JSON.
  const others = [...node.variants.keys()].filter(
    (i) => resolve(node.variants[i]!.node, ctx.defs).kind !== "object",
  );
  const order = picked !== null ? [picked] : node.tag === null ? others : [];
  for (const index of order) {
    const variant = node.variants[index]!.node;
    const draft = kindOf(ctx.kinds, variant).draft(variant, value, ctx);
    if (draft === undefined) continue;
    const variants = blanks(node, ctx);
    variants[index] = { state: "value", draft, json: null };
    return { pick: index, variants };
  }
  return undefined;
}

function textSchema(
  node: UnionNode,
  ctx: CheckContext,
): z.ZodType<JsonValue, UnionDraft | string> {
  return z.custom<UnionDraft | string>().transform((text, zctx) => {
    if (typeof text !== "string") return refuse(zctx, ctx.t("form.required"));
    const parsed = parseText(node, text, ctx);
    return parsed.ok ? parsed.value : refuse(zctx, parsed.message);
  });
}

function variantsSchema(
  node: UnionNode,
  ctx: CheckContext,
): z.ZodType<JsonValue, UnionDraft | string> {
  const checks = node.variants.map((_, i) =>
    slotSchema(variantSlot(node, i), ctx),
  );
  return z.custom<UnionDraft | string>().transform((draft, zctx) => {
    const variant = isUnion(draft) ? draft.variants[draft.pick] : undefined;
    const check = isUnion(draft) ? checks[draft.pick] : undefined;
    if (!isUnion(draft) || !variant || !check)
      return refuse(zctx, ctx.t("form.required"));
    const parsed = check.safeParse(variant);
    if (parsed.success) return tagged(node, draft.pick, parsed.data) ?? null;
    // Each issue lands inside the picked variant's draft.
    for (const issue of parsed.error.issues)
      zctx.addIssue({
        code: "custom",
        message: issue.message,
        path: ["variants", draft.pick, ...issue.path],
      });
    return z.NEVER;
  });
}

export const unionKind: Kind<UnionNode, UnionDraft | string> = {
  layout: (_node, draft) => (typeof draft === "string" ? "field" : "section"),
  compound: true,
  draft: (node, value, ctx) =>
    oneInput(node, ctx.defs)
      ? textDraft(node, value, ctx)
      : variantsDraft(node, value, ctx),
  blank: (node, ctx) =>
    oneInput(node, ctx.defs) ? "" : { pick: 0, variants: blanks(node, ctx) },
  schema: (node, ctx) =>
    oneInput(node, ctx.defs)
      ? textSchema(node, ctx)
      : variantsSchema(node, ctx),
  Widget: UnionWidget,
};

function UnionWidget(props: WidgetProps<UnionNode, UnionDraft | string>) {
  const {
    node,
    draft,
    onChange,
    id,
    describedBy,
    invalid,
    placeholder,
    inner,
  } = props;
  const { defs } = useForms();
  if (typeof draft === "string") {
    const input = {
      id,
      placeholder: placeholder ?? undefined,
      "aria-describedby": describedBy,
      "aria-invalid": invalid || undefined,
    };
    // A text member's suggestions: the hub finds the source through the union.
    const suggests = node.variants.some((v) => {
      const member = resolve(v.node, defs);
      return member.kind === "text" && member.suggest !== null;
    });
    if (suggests)
      return (
        <SuggestInput
          path={inner.path}
          value={draft}
          onChange={onChange}
          input={input}
        />
      );
    return (
      <Input
        {...input}
        value={draft}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return isUnion(draft) ? <Variants {...props} draft={draft} /> : null;
}

/** The variants to pick from, then the picked one's fields. */
function Variants({
  node,
  draft,
  onChange,
  id,
  label,
  labelId,
  describedBy,
  invalid,
  inner,
}: WidgetProps<UnionNode, UnionDraft>) {
  const pick = (key: string) => {
    const index = Number(key);
    if (index !== draft.pick) onChange({ ...draft, pick: index });
  };
  const selected = String(draft.pick);
  return (
    <>
      {node.variants.length <= TOGGLES ? (
        <Choices
          label={label}
          labelledBy={labelId}
          describedBy={describedBy}
          choices={node.variants.map((v, i) => ({
            id: String(i),
            label: v.label,
          }))}
          selected={selected}
          onSelect={pick}
        />
      ) : (
        <Select value={selected} onValueChange={pick}>
          <SelectTrigger
            id={id}
            className="w-full"
            aria-labelledby={labelId}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {node.variants.map((v, i) => (
              <SelectItem key={i} value={String(i)}>
                {v.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Variant key={draft.pick} node={node} index={draft.pick} inner={inner} />
    </>
  );
}

function Variant({
  node,
  index,
  inner,
}: {
  node: UnionNode;
  index: number;
  inner: Scope;
}) {
  const { defs } = useForms();
  // The union's own slot holds its variants.
  const path = variantPath(inner.ancestors.at(-1) ?? "", index);
  const slot = variantSlot(node, index);
  const model = resolve(slot.node, defs);
  if (model.kind !== "object")
    return <Field slot={slot} scope={inner} at={path} />;
  return <VariantFields model={model} path={path} inner={inner} />;
}

/** A model's fields in place, with its help and its own error (a validator across them). */
function VariantFields({
  model,
  path,
  inner,
}: {
  model: ObjectNode;
  path: string;
  inner: Scope;
}) {
  const ctx = useForms();
  const { control, getFieldState, getValues, setValue } =
    useFormContext<FieldValues>();
  const draft = useWatch({ control, name: path }) as SlotDraft | undefined;
  const formState = useFormState({ control, name: `${path}.draft` });
  const box = useRef<HTMLDivElement>(null);
  useFocusOn(path, () => focusIn(box.current));
  const drafts = (draft?.draft ?? {}) as Drafts;
  const missing = model.fields.some((slot) => !drafts[keyOf(slot.name)]);
  useLayoutEffect(() => {
    // A ref's level is drafted as it shows, so a model that holds itself does not recurse.
    if (missing)
      setValue(
        `${path}.draft`,
        fill(model.fields, getValues(`${path}.draft`) as Drafts, ctx),
      );
  }, [missing, model, path, getValues, setValue, ctx]);
  if (missing) return null;
  const error = getFieldState(`${path}.draft`, formState).error?.message;
  const scope = {
    path: `${path}.draft`,
    ancestors: [...inner.ancestors, path],
    inherited: inner.inherited,
  };
  return (
    <div ref={box} className="flex min-w-0 flex-col gap-4">
      {model.help ? (
        <p className="text-sm text-muted-foreground">{model.help}</p>
      ) : null}
      <Fields slots={model.fields} scope={scope} />
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}
