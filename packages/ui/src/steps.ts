// One step of an assistant run, a scene or an automation, as a short line for people.
import type { Entity } from "./host";
import type { Call } from "./wire.gen";

// Arguments that name another entity, shown by its name.
const ENTITY_ARGS = [
  "entity",
  "player",
  "source",
  "output",
  "scene",
  "automation",
];
// Ids that mean nothing to a person.
const HIDDEN_ARGS = ["item", "node", "cursor"];

/** A call, or an assistant's own tool, which has no target. */
export type LabelledStep = Omit<Call, "target"> & { target: string | null };

/** "tapo.light.set · Strip · brightness 25": the operation, its target, the rest in short. */
export function stepLabel(
  step: LabelledStep,
  entities: Readonly<Record<string, Pick<Entity, "name">>>,
): string {
  const nameOf = (id: string) => entities[id]?.name ?? id;
  const parts =
    step.target === null ? [step.op] : [step.op, nameOf(step.target)];
  for (const key of ENTITY_ARGS) {
    const id = step.args[key];
    if (typeof id === "string") parts.push(nameOf(id));
  }
  for (const [key, value] of Object.entries(step.args)) {
    if (ENTITY_ARGS.includes(key) || HIDDEN_ARGS.includes(key) || value == null)
      continue;
    if (key === "entities" && Array.isArray(value)) {
      parts.push(value.map((id) => nameOf(String(id))).join(", "));
    } else if (typeof value === "boolean") {
      parts.push(value ? key : `${key}: off`);
    } else if (typeof value === "string" || typeof value === "number") {
      parts.push(
        key === "query" || key === "fact" ? `“${value}”` : `${key} ${value}`,
      );
    }
  }
  return parts.join(" · ");
}
