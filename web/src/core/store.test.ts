import { describe, expect, test } from "vitest";
import { fakeHub, thing } from "./testing";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("hub store", () => {
  test("snapshot, then live state", () => {
    const { store, send } = fakeHub();
    send({ type: "snapshot", entities: [thing("t.a", { on: false }), thing("t.b", { on: true })], pages: [], plugins: {}, connections: [] });
    expect(store.getState().order).toEqual(["t.a", "t.b"]);
    send({ type: "state", entity_id: "t.a", state: { value: { on: true }, available: true, stale: false, updated_at: 1 } });
    expect(store.getState().entities["t.a"]?.state?.value).toEqual({ on: true });
  });

  test("optimistic change shows at once and stays when the call succeeds", async () => {
    const { store, send, calls } = fakeHub();
    send({ type: "snapshot", entities: [thing("t.a", { on: false, brightness: 10 })], pages: [], plugins: {}, connections: [] });
    const done = store.getState().call("light.set", { entity: "t.a", brightness: 80 }, {
      entityId: "t.a",
      patch: { on: true, brightness: 80 },
    });
    expect(store.getState().entities["t.a"]?.state?.value).toEqual({ on: true, brightness: 80 });
    expect(calls[0]?.args).toEqual({ entity: "t.a", brightness: 80 });

    calls[0]?.resolve();
    await done;
    // Still shown until the hub's state arrives...
    expect(store.getState().entities["t.a"]?.state?.value).toMatchObject({ brightness: 80 });
    send({ type: "state", entity_id: "t.a", state: { value: { on: true, brightness: 79 }, available: true, stale: false, updated_at: 2 } });
    // ...then the hub's value is the truth.
    expect(store.getState().entities["t.a"]?.state?.value).toEqual({ on: true, brightness: 79 });
  });

  test("failed call rolls back and tells the user", async () => {
    const { store, send, calls } = fakeHub();
    send({ type: "snapshot", entities: [thing("t.a", { on: false })], pages: [], plugins: {}, connections: [] });
    const done = store.getState().call("light.toggle", { entity: "t.a" }, { entityId: "t.a", patch: { on: true } });
    calls[0]?.reject();
    await expect(done).rejects.toThrow();
    await flush();
    expect(store.getState().entities["t.a"]?.state?.value).toEqual({ on: false });
    expect(store.getState().notices[0]?.text).toContain("nope");
  });

  test("the raw hub value is kept apart from overlays", () => {
    const { store, send } = fakeHub();
    send({ type: "snapshot", entities: [thing("t.a", { on: false })], pages: [], plugins: {}, connections: [] });
    void store.getState().call("light.toggle", { entity: "t.a" }, { entityId: "t.a", patch: { on: true } }).catch(() => undefined);
    send({ type: "snapshot", entities: [thing("t.a", { on: false })], pages: [], plugins: {}, connections: [] });
    expect(store.getState().entities["t.a"]?.state?.value).toEqual({ on: true });
  });

  test("locale switches messages", () => {
    const { store } = fakeHub();
    store.getState().setLocale("el");
    expect(store.getState().t("light.brightness")).toBe("Φωτεινότητα");
  });
});
