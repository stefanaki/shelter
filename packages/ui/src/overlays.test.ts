import { describe, expect, test } from "vitest";
import * as o from "./overlays";

const bulb = (patch: Record<string, unknown>) => ({
  entityId: "tapo.bulb",
  patch,
});
const rename = (name: string) => ({ entityId: "tapo.bulb", name });

describe("optimistic overlays", () => {
  test("show the patch until the hub has answered and sent state (result first)", () => {
    let list = o.add([], { callId: 1, sentAt: 0, change: bulb({ on: true }) });
    expect(o.apply({ on: false, brightness: 5 }, list, "tapo.bulb")).toEqual({
      on: true,
      brightness: 5,
    });
    list = o.onResult(list, 1, true, 100);
    expect(list).toHaveLength(1); // state not seen yet
    list = o.onState(list, "tapo.bulb", {});
    expect(list).toHaveLength(0);
  });

  test("state first, then result", () => {
    let list = o.add([], { callId: 1, sentAt: 0, change: bulb({ on: true }) });
    list = o.onState(list, "tapo.bulb", {});
    expect(list).toHaveLength(1); // could be a poll from before the change
    list = o.onResult(list, 1, true, 100);
    expect(list).toHaveLength(0);
  });

  test("a rename shows its name until the hub lists the entity with it", () => {
    let list = o.add([], { callId: 1, sentAt: 0, change: rename("Hall") });
    expect(o.nameOf("Porch", list, "tapo.bulb")).toBe("Hall");
    list = o.onState(list, "tapo.bulb", {});
    list = o.onResult(list, 1, true, 100);
    expect(list).toHaveLength(1); // a state is not the new name
    list = o.onEntity(list, "tapo.bulb", "Porch");
    expect(list).toHaveLength(1);
    list = o.onEntity(list, "tapo.bulb", "Hall");
    expect(list).toHaveLength(0);
  });

  test("a failed rename rolls back", () => {
    let list = o.add([], { callId: 1, sentAt: 0, change: rename("Hall") });
    list = o.onResult(list, 1, false, 100);
    expect(o.nameOf("Porch", list, "tapo.bulb")).toBe("Porch");
  });

  test("a failed call rolls back", () => {
    let list = o.add([], { callId: 1, sentAt: 0, change: bulb({ on: true }) });
    list = o.onResult(list, 1, false, 100);
    expect(o.apply({ on: false }, list, "tapo.bulb")).toEqual({ on: false });
  });

  test("answered overlays expire when no state comes", () => {
    let list = o.add([], { callId: 1, sentAt: 0, change: bulb({ on: true }) });
    list = o.onResult(list, 1, true, 1000);
    expect(o.expire(list, 1000 + o.SETTLE_MS - 1)).toHaveLength(1);
    expect(o.expire(list, 1000 + o.SETTLE_MS + 1)).toHaveLength(0);
  });

  test("later patches win and other entities are untouched", () => {
    let list = o.add([], {
      callId: 1,
      sentAt: 0,
      change: bulb({ brightness: 10 }),
    });
    list = o.add(list, {
      callId: 2,
      sentAt: 0,
      change: bulb({ brightness: 40 }),
    });
    list = o.add(list, {
      callId: 3,
      sentAt: 0,
      change: { entityId: "tapo.strip", patch: { on: false } },
    });
    expect(o.apply({ brightness: 1 }, list, "tapo.bulb")).toEqual({
      brightness: 40,
    });
    expect(
      o.onState(list, "tapo.strip", {}).filter((x) => x.sawState),
    ).toHaveLength(1);
  });

  test("an item's patch changes that item of the list alone, and rolls back alone", () => {
    const item = (index: number, value: number) => ({
      entityId: "zigbee.lock",
      item: { key: "config", index, patch: { value } },
    });
    const value = {
      config: [
        { property: "a", value: 1 },
        { property: "b", value: 2 },
      ],
      on: true,
    };
    let list = o.add([], { callId: 1, sentAt: 0, change: item(0, 10) });
    list = o.add(list, { callId: 2, sentAt: 0, change: item(1, 20) });
    expect(o.apply(value, list, "zigbee.lock")).toEqual({
      config: [
        { property: "a", value: 10 },
        { property: "b", value: 20 },
      ],
      on: true,
    });
    list = o.onResult(list, 1, false, 100);
    expect(o.apply(value, list, "zigbee.lock")).toEqual({
      config: [
        { property: "a", value: 1 },
        { property: "b", value: 20 },
      ],
      on: true,
    });
  });

  test("an item's patch ends with a state whose item has its value, not before", () => {
    const change = {
      entityId: "zigbee.lock",
      item: { key: "config", index: 1, patch: { value: { user: 2 } } },
    };
    const state = (value: unknown) => ({
      config: [{ value: 1 }, { value }],
    });
    let list = o.add([], { callId: 1, sentAt: 0, change });
    list = o.onResult(list, 1, true, 100);
    list = o.onState(list, "zigbee.lock", state(null));
    expect(list).toHaveLength(1);
    expect(o.expire(list, 100 + o.SETTLE_MS + 1)).toHaveLength(0);
    list = o.onState(list, "zigbee.lock", state({ user: 2 }));
    expect(list).toHaveLength(0);
  });
});
