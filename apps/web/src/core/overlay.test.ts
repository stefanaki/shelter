import { describe, expect, test } from "vitest";
import * as o from "./overlay";

const base = { entityId: "tapo.bulb", sentAt: 0 };

describe("optimistic overlays", () => {
  test("show the patch until the hub has answered and sent state (result first)", () => {
    let list = o.add([], { ...base, callId: 1, patch: { on: true } });
    expect(o.apply({ on: false, brightness: 5 }, list, "tapo.bulb")).toEqual({
      on: true,
      brightness: 5,
    });
    list = o.onResult(list, 1, true, 100);
    expect(list).toHaveLength(1); // state not seen yet
    list = o.onState(list, "tapo.bulb");
    expect(list).toHaveLength(0);
  });

  test("state first, then result", () => {
    let list = o.add([], { ...base, callId: 1, patch: { on: true } });
    list = o.onState(list, "tapo.bulb");
    expect(list).toHaveLength(1); // could be a poll from before the change
    list = o.onResult(list, 1, true, 100);
    expect(list).toHaveLength(0);
  });

  test("a failed call rolls back", () => {
    let list = o.add([], { ...base, callId: 1, patch: { on: true } });
    list = o.onResult(list, 1, false, 100);
    expect(o.apply({ on: false }, list, "tapo.bulb")).toEqual({ on: false });
  });

  test("answered overlays expire when no state comes", () => {
    let list = o.add([], { ...base, callId: 1, patch: { on: true } });
    list = o.onResult(list, 1, true, 1000);
    expect(o.expire(list, 1000 + o.SETTLE_MS - 1)).toHaveLength(1);
    expect(o.expire(list, 1000 + o.SETTLE_MS + 1)).toHaveLength(0);
  });

  test("later patches win and other entities are untouched", () => {
    let list = o.add([], { ...base, callId: 1, patch: { brightness: 10 } });
    list = o.add(list, { ...base, callId: 2, patch: { brightness: 40 } });
    list = o.add(list, {
      ...base,
      entityId: "tapo.strip",
      callId: 3,
      patch: { on: false },
    });
    expect(o.apply({ brightness: 1 }, list, "tapo.bulb")).toEqual({
      brightness: 40,
    });
    expect(
      o.onState(list, "tapo.strip").filter((x) => x.sawState),
    ).toHaveLength(1);
  });
});
