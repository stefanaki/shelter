import { z } from "zod";
import type { Choice, ChoiceNode, JsonValue } from "../../wire.gen";
import { Choices } from "../../components/shelter/Choices";
import { useForms } from "../context";
import { refuse, type Kind, type WidgetProps } from "../draft";
import { Combobox } from "./combobox";

/** Up to this many options are chips that wrap, never a Select: each in view, picked with
 * one press. Past it a list is too long to read as chips, and is searched in a Combobox. */
export const CHIPS = 15;
// No option's key: an option's value is a string, number or boolean.
const NONE = "null";

export const keyOf = (value: Choice) => JSON.stringify(value);

/** The key of the option that holds `value`, or undefined. */
export function optionKey(
  node: ChoiceNode,
  value: JsonValue,
): string | undefined {
  const option = node.options.find((o) => o.value === value);
  return option ? keyOf(option.value) : undefined;
}

export function optionOf(node: ChoiceNode, key: string): Choice | undefined {
  return node.options.find((o) => keyOf(o.value) === key)?.value;
}

export const choiceKind: Kind<ChoiceNode, string> = {
  layout: (node) => (node.options.length <= CHIPS ? "group" : "field"),
  draft: (node, value) => optionKey(node, value),
  blank: () => "",
  isBlank: (draft) => draft === "",
  schema: (node, { t }) =>
    z.string().transform((key, ctx) => {
      if (key === "") return refuse(ctx, t("form.required"));
      return optionOf(node, key) ?? refuse(ctx, t("form.option"));
    }),
  Widget: ChoiceWidget,
};

function ChoiceWidget({
  node,
  draft,
  onChange,
  state,
  fallback,
  id,
  label,
  labelId,
  describedBy,
  invalid,
}: WidgetProps<ChoiceNode, string>) {
  const { t } = useForms();
  // None is a choice of its own unless null is the default, which reset gives back.
  const none = node.nullable && fallback?.value !== null;
  const options = node.options.map((o) => ({
    key: keyOf(o.value),
    label: o.label,
  }));
  if (options.length <= CHIPS) {
    const choices = [
      ...options.map((o) => ({ id: o.key, label: o.label })),
      ...(none ? [{ id: NONE, label: t("form.none") }] : []),
    ];
    return (
      <Choices
        label={label}
        labelledBy={labelId}
        describedBy={describedBy}
        choices={choices}
        selected={state === "null" ? (none ? NONE : null) : draft || null}
        onSelect={(key) => onChange(key === NONE ? "" : key)}
      />
    );
  }
  return (
    <Combobox
      id={id}
      options={
        none ? [...options, { key: NONE, label: t("form.none") }] : options
      }
      selected={state === "null" && none ? [NONE] : [draft]}
      onPick={(key) => onChange(key === NONE ? "" : key)}
      describedBy={describedBy}
      invalid={invalid}
    />
  );
}
