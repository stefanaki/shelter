import type { Entity } from "./host";
import type { Call } from "./wire.gen";

/** A call, or an assistant's own tool, which has no target. */
export type LabelledStep = Omit<Call, "target"> & { target: string | null };

export interface StepLabelOptions {
  /** Argument names to omit from the short summary (e.g. opaque ids). */
  hide?: readonly string[];
  /** String argument names whose value shows in quotes without the key. */
  quote?: readonly string[];
}

// Entity ids have the hub's `<connection>.<local_id>` shape (matches stopped/gone ones too).
const ENTITY_ID = /^[a-z][a-z0-9_]*\.[a-z0-9_-]+$/;

function isEntityId(
  value: unknown,
  entities: Readonly<Record<string, Pick<Entity, "name">>>,
): value is string {
  return (
    typeof value === "string" && (value in entities || ENTITY_ID.test(value))
  );
}

function isEntityIdList(
  value: unknown,
  entities: Readonly<Record<string, Pick<Entity, "name">>>,
): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((v) => isEntityId(v, entities))
  );
}

/** "tapo.light.set · Strip · brightness 25": the operation, its target, the rest in short. */
export function stepLabel(
  step: LabelledStep,
  entities: Readonly<Record<string, Pick<Entity, "name">>>,
  options: StepLabelOptions = {},
): string {
  const hide = new Set(options.hide ?? []);
  const quote = new Set(options.quote ?? []);
  const nameOf = (id: string) => entities[id]?.name ?? id;
  const parts =
    step.target === null ? [step.op] : [step.op, nameOf(step.target)];
  const rest: string[] = [];
  for (const [key, value] of Object.entries(step.args)) {
    if (hide.has(key) || value == null) continue;
    // Before the entity check: a quoted text may look like an id ("bbc.com").
    if (quote.has(key) && typeof value === "string") {
      rest.push(`“${value}”`);
    } else if (isEntityId(value, entities)) {
      parts.push(nameOf(value));
    } else if (isEntityIdList(value, entities)) {
      parts.push(value.map(nameOf).join(", "));
    } else if (typeof value === "boolean") {
      rest.push(value ? key : `${key}: off`);
    } else if (typeof value === "string" || typeof value === "number") {
      rest.push(`${key} ${value}`);
    }
  }
  return [...parts, ...rest].join(" · ");
}
