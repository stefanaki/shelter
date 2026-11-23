// One step of an assistant run, a scene or an automation, as a short line for people.
import type { EntityOut } from "./api.gen";

// Arguments that name the thing acted on, shown by its name first.
const TARGETS = ["entity", "player", "source", "output", "scene", "automation"];

/** "tapo.set_light · Strip · brightness 25": the action, what it acted on, the rest in
 * short. */
export function stepLabel(
  step: { action: string; args: Record<string, unknown> },
  entities: Record<string, EntityOut>,
): string {
  const parts = [step.action];
  for (const key of TARGETS) {
    const id = step.args[key];
    if (typeof id === "string") parts.push(entities[id]?.name ?? id);
  }
  for (const [key, value] of Object.entries(step.args)) {
    if (TARGETS.includes(key) || value == null) continue;
    if (key === "entities" && Array.isArray(value)) {
      parts.push(value.map((id) => entities[String(id)]?.name ?? String(id)).join(", "));
    } else if (key === "item" || key === "node" || key === "cursor") {
      continue; // ids mean nothing to a person
    } else if (typeof value === "boolean") {
      parts.push(value ? key : `${key}: off`);
    } else if (typeof value === "string" || typeof value === "number") {
      parts.push(key === "query" || key === "fact" ? `“${value}”` : `${key} ${value}`);
    }
  }
  return parts.join(" · ");
}
