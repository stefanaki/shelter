// A choice: a toggle group up to 4 options, a Select up to 15, a searchable Combobox above.
// The draft is the chosen value as JSON ("" for none), so 1 and "1" stay apart.
import { z } from "zod";
import type { Choice, ChoiceNode, JsonValue } from "../../wire.gen";
import { Choices } from "../../components/shelter/Choices";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { useForms } from "../context";
import { refuse, type Kind, type WidgetProps } from "../draft";
import { Combobox } from "./combobox";

export const TOGGLES = 4;
export const SELECT = 15;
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
  layout: (node) => (node.options.length <= TOGGLES ? "group" : "field"),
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
  if (options.length <= TOGGLES) {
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
  if (options.length <= SELECT) {
    return (
      <Select
        value={state === "null" && none ? NONE : draft}
        onValueChange={(key) => onChange(key === NONE ? "" : key)}
      >
        <SelectTrigger
          id={id}
          className="w-full"
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
        >
          <SelectValue placeholder={t("form.choose")} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.key} value={o.key}>
              {o.label}
            </SelectItem>
          ))}
          {none ? <SelectItem value={NONE}>{t("form.none")}</SelectItem> : null}
        </SelectContent>
      </Select>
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
