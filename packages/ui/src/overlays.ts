import type { Entity, Optimistic } from "./host";
import { sameValue } from "./sameValue";

/** `value` as an optimistic change has it. A rename leaves it as it is, and so does a patch
 * of an item that is not there, or is not an object. */
export function withOptimistic(
  value: Record<string, unknown>,
  change: Optimistic,
): Record<string, unknown> {
  if ("patch" in change) return { ...value, ...change.patch };
  if ("name" in change) return value;
  const { key, index, patch } = change.item;
  const list = value[key];
  if (!Array.isArray(list)) return value;
  const item: unknown = list[index];
  if (typeof item !== "object" || item === null || Array.isArray(item))
    return value;
  const items: unknown[] = [...list];
  items[index] = { ...item, ...patch };
  return { ...value, [key]: items };
}

/** Whether a state of the entity with `value` ends an answered change. Any state ends a
 * patch of the value. An item's patch ends once its item has each patched key: the other
 * items of the list report on their own (a sensor's reading, another item's save), and
 * would else put the old value back until the change comes. A state never ends a rename. */
function stateEnds(
  value: Record<string, unknown> | null,
  change: Optimistic,
): boolean {
  if ("patch" in change) return true;
  if ("name" in change) return false;
  const { key, index, patch } = change.item;
  const list = value?.[key];
  if (!Array.isArray(list)) return false;
  const item: unknown = list[index];
  if (typeof item !== "object" || item === null || Array.isArray(item))
    return false;
  const keys = new Map(Object.entries(item));
  return Object.entries(patch).every(([name, patched]) =>
    sameValue(keys.get(name), patched),
  );
}

export interface Overlay {
  callId: number;
  change: Optimistic;
  sentAt: number;
  ok: boolean; // the hub answered ok, waiting for a state that ends it
  sawState: boolean; // a state that ends it (`stateEnds`) arrived after sending
}

// If the action changed nothing, the hub sends no state; don't wait forever.
export const SETTLE_MS = 3000;

export function add(
  list: Overlay[],
  o: Omit<Overlay, "ok" | "sawState">,
): Overlay[] {
  return [...list, { ...o, ok: false, sawState: false }];
}

/** Marks the overlays that `caughtUp` says the hub has caught up with: drops the answered
 * ones, and keeps the others until their answer. */
function caughtUp(
  list: Overlay[],
  isCaughtUp: (o: Overlay) => boolean,
): Overlay[] {
  return list
    .filter((o) => !(isCaughtUp(o) && o.ok))
    .map((o) => (isCaughtUp(o) ? { ...o, sawState: true } : o));
}

/** A state of the entity with `value` came: it ends the changes it shows (`stateEnds`). */
export function onState(
  list: Overlay[],
  entityId: string,
  value: Record<string, unknown> | null,
): Overlay[] {
  return caughtUp(
    list,
    (o) => o.change.entityId === entityId && stateEnds(value, o.change),
  );
}

/** The hub lists the entity with `name`: a rename to it has caught up. */
export function onEntity(
  list: Overlay[],
  entityId: string,
  name: string,
): Overlay[] {
  return caughtUp(
    list,
    (o) =>
      o.change.entityId === entityId &&
      "name" in o.change &&
      o.change.name === name,
  );
}

export function onResult(
  list: Overlay[],
  callId: number,
  ok: boolean,
  now: number,
): Overlay[] {
  return list.flatMap((o) => {
    if (o.callId !== callId) return [o];
    if (!ok || o.sawState) return [];
    return [{ ...o, ok: true, sentAt: now }];
  });
}

/** Drop answered overlays whose state never came. */
export function expire(list: Overlay[], now: number): Overlay[] {
  return list.filter((o) => !(o.ok && now - o.sentAt > SETTLE_MS));
}

/** The entity's name as the latest rename on its way has it. */
export function nameOf(
  name: string,
  list: Overlay[],
  entityId: string,
): string {
  let out = name;
  for (const o of list)
    if (o.change.entityId === entityId && "name" in o.change)
      out = o.change.name;
  return out;
}

/** The entity's value with the changes on their way, the latest last. */
export function apply(
  value: Record<string, unknown>,
  list: Overlay[],
  entityId: string,
): Record<string, unknown> {
  let out = value;
  for (const o of list)
    if (o.change.entityId === entityId) out = withOptimistic(out, o.change);
  return out;
}

/** The entity as the UI shows it: its name and state value with the changes on their way. */
export function overlaid(entity: Entity, list: Overlay[]): Entity {
  if (!list.some((o) => o.change.entityId === entity.id)) return entity;
  const name = nameOf(entity.name, list, entity.id);
  const state = entity.state;
  if (!state?.value) return { ...entity, name };
  return {
    ...entity,
    name,
    state: { ...state, value: apply(state.value, list, entity.id) },
  };
}
