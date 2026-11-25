// Optimistic updates. A call's expected change is laid over the entity's value right away,
// and removed when the hub has caught up: the call failed (roll back), or it succeeded and
// a state message for the entity has arrived since it was sent. The result and the state
// change travel separately and may arrive in either order (architecture §5.4).

export type Patch = Record<string, unknown>;

export interface Overlay {
  callId: number;
  entityId: string;
  patch: Patch;
  sentAt: number;
  ok: boolean; // the hub answered ok, waiting for its state
  sawState: boolean; // a state message for the entity arrived after sending
}

// If the action changed nothing, the hub sends no state; don't wait forever.
export const SETTLE_MS = 3000;

export function add(
  list: Overlay[],
  o: Omit<Overlay, "ok" | "sawState">,
): Overlay[] {
  return [...list, { ...o, ok: false, sawState: false }];
}

export function onState(list: Overlay[], entityId: string): Overlay[] {
  return list
    .filter((o) => !(o.entityId === entityId && o.ok))
    .map((o) => (o.entityId === entityId ? { ...o, sawState: true } : o));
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

export function apply(value: Patch, list: Overlay[], entityId: string): Patch {
  let out = value;
  for (const o of list)
    if (o.entityId === entityId) out = { ...out, ...o.patch };
  return out;
}
