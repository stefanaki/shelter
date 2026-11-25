// What a form holds while it is edited: a draft per slot, and the module of each node kind
// that reads, checks and draws its drafts (docs/ui.md §8.5).
import type { ReactNode } from "react";
import { z } from "zod";
import type {
  Default,
  FormNode,
  FormSpec,
  JsonValue,
  ObjectNode,
} from "../wire.gen";
import type { useSdkT } from "../i18n";

export type SdkT = ReturnType<typeof useSdkT>;

/** A kind's draft: the text an input holds, a switch, a list's plain items or its items as
 * slots (a map's rows, a tuple's items), a secret, a union's variants, or an object's slots. */
export type Draft =
  | string
  | boolean
  | null
  | readonly string[]
  | readonly SlotDraft[]
  | SecretDraft
  | UnionDraft
  | Drafts;
export interface Drafts {
  [name: string]: SlotDraft;
}

/** A secret: whether the hub holds one, and the text typed; null keeps the one it holds. */
export interface SecretDraft {
  held: boolean;
  text: string | null;
}

/** A union: the variant picked, and a draft per variant, so each keeps its own. */
export interface UnionDraft {
  pick: number;
  variants: readonly SlotDraft[];
}

/** Unset: the default applies and nothing is sent. Null: a nullable field's null. */
type SlotState = "unset" | "null" | "value";

export interface SlotDraft {
  state: SlotState;
  draft: Draft;
  /** The JSON text of a stored value that the kind cannot hold; null while the kind edits it. */
  json: string | null;
}

/** How a field is laid out: label over control, label over a group of controls (named by
 * the label's id), a switch at the right of its row, a state and its buttons at the right of
 * the row (named by the label's id), a legend over nested fields, or nothing. */
export type Layout = "field" | "group" | "row" | "line" | "section" | "hidden";

export interface KindContext {
  kinds: Registry;
  t: SdkT;
  defs: FormSpec["defs"];
}

export interface CheckContext extends KindContext {
  /** The slot has no default: an empty draft is refused. */
  required: boolean;
}

/** Where a nested object's slots live in the form's drafts. */
export interface Scope {
  path: string;
  /** The paths of the slots that hold this one: an edit gives each of them a value. */
  ancestors: readonly string[];
  /** A slot above has no value of its own, so these show its default. */
  inherited: boolean;
}

export interface WidgetProps<N extends FormNode, D extends Draft> {
  node: N;
  draft: D;
  onChange(draft: D): void;
  state: SlotState;
  /** Makes the slot unset again; null when it has no default. */
  reset: (() => void) | null;
  /** Makes a nullable slot null, even when null is its default; null when it is not nullable. */
  clear: (() => void) | null;
  /** The slot's default, or null when it has none. */
  fallback: Default | null;
  id: string;
  label: string;
  labelId: string;
  describedBy: string | undefined;
  invalid: boolean;
  placeholder: string | null;
  /** The scope of the slots inside this one. */
  inner: Scope;
}

// Methods, not function properties: a kind's own draft type stays assignable to `Draft`.
export interface Kind<N extends FormNode, D extends Draft> {
  /** Without a draft: whether the kind is hidden. */
  layout(node: N, draft?: D): Layout;
  /** The widget shows whether the slot holds a value and offers its own undo (a secret's
   * Saved, Replace and Clear): the field shows no default badge, dot or reset, and a
   * collapsed group counts the slot only when `changed` says so. */
  ownState?: { changed(draft: D, state: SlotState): boolean };
  /** The draft of a stored value; undefined when this kind cannot hold it. */
  draft(node: N, value: JsonValue, ctx: KindContext): D | undefined;
  /** The draft of no value: an empty input. */
  blank(node: N, ctx: KindContext): D;
  /** The person emptied it: a nullable field becomes null. */
  isBlank?(draft: D): boolean;
  /** From the draft to its JSON value, with the part of the rules the browser checks;
   * undefined leaves the slot out (a kept secret). */
  schema(node: N, ctx: CheckContext): z.ZodType<JsonValue | undefined, D>;
  /** Its field has the menu of a compound kind: "Edit as JSON", and None when nullable. */
  compound?: boolean;
  /** The object whose fields open on a screen of their own; null when drawn in place. */
  opens?(node: N): ObjectNode | null;
  /** The limits for the field's muted line ("10–600 s"). */
  limits?(node: N, t: SdkT): string | null;
  Widget(props: WidgetProps<N, D>): ReactNode;
}

type NodeOf<K extends FormNode["kind"]> = Extract<FormNode, { kind: K }>;

/** One module per node kind: a kind without one does not compile. */
export type Registry = {
  readonly [K in FormNode["kind"]]: Kind<NodeOf<K>, Draft>;
};

export function kindOf<N extends FormNode>(
  kinds: Registry,
  node: N,
): Kind<N, Draft> {
  // Indexing by a union of kinds gives a union of modules; the node's own kind picks one.
  return kinds[node.kind] as unknown as Kind<N, Draft>;
}

/** A ref as the node it names, with the ref's own label, help and nullable; any other node as
 * it is. A name the defs lack gives JSON. */
export function resolve(node: FormNode, defs: FormSpec["defs"]): FormNode {
  if (node.kind !== "ref") return node;
  const { label, help, nullable } = node;
  const target = defs[node.name];
  if (!target)
    return {
      kind: "json",
      label,
      help,
      nullable,
      schema: {},
      reason: "unknown",
    };
  return {
    ...target,
    label: label ?? target.label,
    help: help ?? target.help,
    nullable,
  };
}

export const isRecord = (
  value: unknown,
): value is { [key: string]: JsonValue } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Refuses the draft with a message, inside a zod transform. */
export function refuse(ctx: z.RefinementCtx, message: string): never {
  ctx.addIssue({ code: "custom", message });
  return z.NEVER;
}
