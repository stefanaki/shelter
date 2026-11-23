// The hub's issues on their fields (docs/ui.md §8.5): where an issue's loc is in the form, and
// what it says, from pydantic's `type` and `ctx` in the person's language.
import type { FormNode, FormSpec, IssueOut, JsonValue } from "../api.gen";
import { resolve, type SdkT } from "./draft";
import { itemPath, listShape } from "./kinds/shape";
import { join, keyOf, WHOLE } from "./slot";

export type Loc = readonly (string | number)[];

/** A slot that an issue's loc passes through: its path in the drafts, and the loc below it. */
export interface Place {
  path: string;
  rest: Loc;
}

/** The slots that `loc` passes through, outermost first, into objects, refs and list items.
 * Any other kind (a list of plain values, a map) takes the rest of the loc. Empty when no field
 * shows it: the value as a whole, a name the form lacks, a hidden const. */
export function locate(form: FormSpec, loc: Loc): Place[] {
  if (form.root.kind !== "object") return loc.length ? [{ path: keyOf(WHOLE), rest: loc }] : [];
  const places: Place[] = [];
  let node: FormNode = form.root;
  let path = "";
  for (const [i, step] of loc.entries()) {
    if (node.kind === "object") {
      const slot = node.fields.find((s) => s.name === step);
      if (!slot || slot.node.kind === "const") return [];
      path = join(path, keyOf(slot.name));
      node = slot.node;
    } else if (node.kind === "list" && listShape(node) === "items" && typeof step === "number") {
      path = itemPath(path, step);
      node = node.item;
    } else break;
    places.push({ path, rest: loc.slice(i + 1) });
    node = resolve(node, form.defs);
    if (node.kind === "object") path = join(path, "draft");
  }
  return places;
}

type Ctx = IssueOut["ctx"];
const shown = (value: JsonValue | undefined) => (typeof value === "number" ? value : String(value ?? ""));

const MESSAGES: Readonly<Record<string, (ctx: Ctx, t: SdkT) => string>> = {
  missing: (_, t) => t("form.required"),
  string_too_short: (c, t) => t("form.minLength", { min: shown(c.min_length) }),
  string_too_long: (c, t) => t("form.maxLength", { max: shown(c.max_length) }),
  too_short: (c, t) => t("form.minItems", { min: shown(c.min_length) }),
  too_long: (c, t) => t("form.maxItems", { max: shown(c.max_length) }),
  greater_than_equal: (c, t) => t("form.min", { min: shown(c.ge) }),
  less_than_equal: (c, t) => t("form.max", { max: shown(c.le) }),
  greater_than: (c, t) => t("form.above", { min: shown(c.gt) }),
  less_than: (c, t) => t("form.below", { max: shown(c.lt) }),
  multiple_of: (c, t) => t("form.multipleOf", { step: shown(c.multiple_of) }),
  int_parsing: (_, t) => t("form.integer"),
  int_type: (_, t) => t("form.integer"),
  int_from_float: (_, t) => t("form.integer"),
  float_parsing: (_, t) => t("form.number"),
  float_type: (_, t) => t("form.number"),
  enum: (_, t) => t("form.option"),
  literal_error: (_, t) => t("form.option"),
  // The hub's own: a value the entity does not offer.
  not_offered: (_, t) => t("form.option"),
  string_pattern_mismatch: (_, t) => t("form.pattern"),
  url_parsing: (_, t) => t("form.pattern"),
  url_scheme: (_, t) => t("form.pattern"),
  ip_any_address: (_, t) => t("form.pattern"),
  ip_v4_address: (_, t) => t("form.pattern"),
  ip_v6_address: (_, t) => t("form.pattern"),
  date_parsing: (_, t) => t("form.pattern"),
  date_from_datetime_parsing: (_, t) => t("form.pattern"),
  time_parsing: (_, t) => t("form.pattern"),
  datetime_parsing: (_, t) => t("form.pattern"),
  datetime_from_date_parsing: (_, t) => t("form.pattern"),
  time_delta_parsing: (_, t) => t("form.pattern"),
};

/** What an issue says: from its type and ctx, a plugin's own ValueError as written, else
 * pydantic's message. */
export function issueText(issue: IssueOut, t: SdkT): string {
  const error = issue.ctx.error;
  if ((issue.type === "value_error" || issue.type === "assertion_error") && typeof error === "string") return error;
  return MESSAGES[issue.type]?.(issue.ctx, t) ?? issue.message;
}

/** The message on a field for an issue `rest` below it: an item's number, or the path. */
export function placedText(rest: Loc, message: string, t: SdkT): string {
  const [first] = rest;
  if (rest.length === 1 && typeof first === "number") return t("form.item", { n: first + 1, message });
  return rest.length ? t("form.at", { path: rest.join("."), message }) : message;
}

export interface Target {
  /** Whether the slot at `path` holds a stored value that its kind cannot, shown as JSON. */
  misfit(path: string): boolean;
  /** Whether the form has a slot at `path` (a list's item past its end has none). */
  has(path: string): boolean;
  /** Shows `message` on the slot at `path`. */
  set(path: string, message: string): void;
}

/** Puts each issue on its field, the first one per field; returns what no field shows, for
 * the form's alert. A field edited as JSON takes the issues inside it. */
export function place(form: FormSpec, issues: readonly IssueOut[], t: SdkT, target: Target): string[] {
  const unplaced: string[] = [];
  const taken = new Set<string>();
  for (const issue of issues) {
    const message = issueText(issue, t);
    const places = locate(form, issue.loc).filter((p) => target.has(p.path));
    const at = places.find((p) => target.misfit(p.path)) ?? places.at(-1);
    if (!at) {
      unplaced.push(placedText(issue.loc, message, t));
      continue;
    }
    if (taken.has(at.path)) continue;
    taken.add(at.path);
    target.set(at.path, placedText(at.rest, message, t));
  }
  return unplaced;
}
