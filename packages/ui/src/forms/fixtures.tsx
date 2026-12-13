import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect } from "vitest";
import type {
  BooleanNode,
  Choice,
  ChoiceNode,
  FormNode,
  FormSpec,
  JsonValue,
  ListNode,
  MapNode,
  NumberNode,
  ObjectNode,
  RefNode,
  SecretNode,
  Slot,
  TextNode,
  TupleNode,
  UnionNode,
} from "../wire.gen";
import corpus from "./corpus.gen.json";
import { SchemaForm } from "./SchemaForm";
import type { Stored, Values } from "./slot";

export const text = (extra: Partial<TextNode> = {}): TextNode => ({
  kind: "text",
  format: "plain",
  label: null,
  help: null,
  nullable: false,
  min_length: null,
  max_length: null,
  pattern: null,
  suggest: null,
  ...extra,
});
export const number = (extra: Partial<NumberNode> = {}): NumberNode => ({
  kind: "number",
  integer: false,
  label: null,
  help: null,
  nullable: false,
  minimum: null,
  maximum: null,
  exclusive_minimum: null,
  exclusive_maximum: null,
  multiple_of: null,
  unit: null,
  ...extra,
});
export const boolean = (extra: Partial<BooleanNode> = {}): BooleanNode => ({
  kind: "boolean",
  label: null,
  help: null,
  nullable: false,
  ...extra,
});
export const object = (
  fields: Slot[],
  extra: Partial<ObjectNode> = {},
): ObjectNode => ({
  kind: "object",
  fields,
  label: null,
  help: null,
  nullable: false,
  ...extra,
});
export const secret = (extra: Partial<SecretNode> = {}): SecretNode => ({
  kind: "secret",
  label: null,
  help: null,
  nullable: false,
  managed: false,
  multiline: false,
  ...extra,
});
/** A choice of these values, each labelled by its value in upper case. */
export const choice = (
  values: (string | number | boolean)[],
  extra: Partial<ChoiceNode> = {},
): ChoiceNode => ({
  kind: "choice",
  label: null,
  help: null,
  nullable: false,
  options: values.map((value) => ({
    value,
    label: String(value).toUpperCase(),
  })),
  ...extra,
});
export const list = (
  item: FormNode,
  extra: Partial<ListNode> = {},
): ListNode => ({
  kind: "list",
  item,
  label: null,
  help: null,
  nullable: false,
  min_items: null,
  max_items: null,
  unique: false,
  ...extra,
});
export const map = (
  value: FormNode,
  extra: Partial<MapNode> = {},
): MapNode => ({
  kind: "map",
  key: text(),
  value,
  label: null,
  help: null,
  nullable: false,
  ...extra,
});
export const tuple = (
  items: FormNode[],
  extra: Partial<TupleNode> = {},
): TupleNode => ({
  kind: "tuple",
  items,
  label: null,
  help: null,
  nullable: false,
  ...extra,
});
/** A union of these variants, by label; a tag value each when `tag` is given. */
export const union = (
  variants: [string, FormNode, Choice?][],
  extra: Partial<UnionNode> = {},
): UnionNode => ({
  kind: "union",
  tag: null,
  variants: variants.map(([label, node, tag]) => ({
    label,
    node,
    tag: tag ?? null,
  })),
  label: null,
  help: null,
  nullable: false,
  ...extra,
});
export const ref = (name: string, extra: Partial<RefNode> = {}): RefNode => ({
  kind: "ref",
  name,
  label: null,
  help: null,
  nullable: false,
  ...extra,
});
/** A slot labelled by its name; `default` is its default value, absent when required. */
export const slot = (
  name: string,
  node: FormNode,
  extra: Partial<Omit<Slot, "default">> & { default?: JsonValue } = {},
): Slot => {
  const { default: value, ...rest } = extra;
  return {
    name,
    node: { ...node, label: node.label ?? name },
    required: value === undefined,
    default: value === undefined ? null : { value },
    group: null,
    placeholder: null,
    ...rest,
  };
};
export const spec = (fields: Slot[], help: string | null = null): FormSpec => ({
  root: object(fields, { help }),
  defs: {},
});

/** The shipped plugins' forms with their stored values, from the corpus. */
export const shippedForms = corpus.plugins;
/** A shipped plugin's form. */
export const pluginForm = (id: keyof typeof shippedForms) =>
  shippedForms[id].form as FormSpec;

/** What the drawn forms sent, in order; a test empties it first. */
export const sent: Values[] = [];
export const draw = (
  form: FormSpec,
  stored?: Stored,
  secretsSet?: readonly string[],
) =>
  render(
    <SchemaForm
      form={form}
      stored={stored}
      secretsSet={secretsSet}
      onSubmit={(v) => void sent.push(v)}
    />,
  );
export const save = async () => {
  const before = sent.length;
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent.length).toBe(before + 1));
  return sent.at(-1);
};
export const refused = async (message: string) => {
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
  expect(sent).toEqual([]);
};
export const input = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement;
export const type = (label: string, value: string) =>
  fireEvent.change(input(label), { target: { value } });
/** The field around a control: its label row, the control and its muted line. */
export const fieldOf = (label: string) =>
  within(input(label).closest<HTMLElement>("[data-state]")!);
/** The action `item` of the compound field labelled `label`. */
export const action = (label: string, item: string) =>
  within(screen.getByRole("group", { name: `Actions for ${label}` })).getByRole(
    "button",
    { name: item },
  ) as HTMLButtonElement;
/** Presses the action `item` of the compound field labelled `label`. */
export function menu(label: string, item: string) {
  fireEvent.click(action(label, item));
}
