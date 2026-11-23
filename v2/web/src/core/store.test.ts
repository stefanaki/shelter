import { describe, expect, test } from "vitest";
import type { EntityOut, PageOut } from "@shelter/sdk";
import { connection, fakeHub, thing } from "./testing";

const flush = () => new Promise((r) => setTimeout(r, 0));
const sync = (entities: EntityOut[], connections = [connection("t")]) =>
  ({ type: "sync", entities, connections, pages: [] as PageOut[] }) as const;
const page = (id: string): PageOut => ({
  id,
  connection: id.split(".")[0] ?? "",
  title: id,
  icon: null,
  entities: [],
  queries: [],
});
const state = (id: string, value: Record<string, unknown> | null, status: "live" | "offline" = "live") =>
  ({ type: "state", id, value, status, at: 1 }) as const;

describe("hub store", () => {
  test("sync, then live state", () => {
    const { store, send } = fakeHub();
    send(sync([thing("t.a", { on: false }), thing("t.b", { on: true })]));
    expect(store.getState().order).toEqual(["t.a", "t.b"]);
    send(state("t.a", { on: true }));
    expect(store.getState().entities["t.a"]?.state?.value).toEqual({ on: true });
  });

  test("optimistic change shows at once and stays when the call succeeds", async () => {
    const { store, send, calls } = fakeHub();
    send(sync([thing("t.a", { on: false, brightness: 10 })]));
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
    send(state("t.a", { on: true, brightness: 79 }));
    // ...then the hub's value is the truth.
    expect(store.getState().entities["t.a"]?.state?.value).toEqual({ on: true, brightness: 79 });
  });

  test("failed call rolls back and tells the user", async () => {
    const { store, send, calls } = fakeHub();
    send(sync([thing("t.a", { on: false })]));
    const done = store.getState().call("light.toggle", { entity: "t.a" }, { entityId: "t.a", patch: { on: true } });
    calls[0]?.reject();
    await expect(done).rejects.toThrow();
    await flush();
    expect(store.getState().entities["t.a"]?.state?.value).toEqual({ on: false });
    expect(store.getState().notices[0]?.text).toContain("nope");
  });

  test("the raw hub value is kept apart from overlays", () => {
    const { store, send } = fakeHub();
    send(sync([thing("t.a", { on: false })]));
    void store.getState().call("light.toggle", { entity: "t.a" }, { entityId: "t.a", patch: { on: true } }).catch(() => undefined);
    send(sync([thing("t.a", { on: false })]));
    expect(store.getState().entities["t.a"]?.state?.value).toEqual({ on: true });
  });

  test("a state without a value keeps the optimistic patch off it", () => {
    const { store, send } = fakeHub();
    send(sync([thing("t.a", { on: false })]));
    void store.getState().call("light.toggle", { entity: "t.a" }, { entityId: "t.a", patch: { on: true } }).catch(() => undefined);
    send(state("t.a", null, "offline"));
    expect(store.getState().entities["t.a"]?.state).toEqual({ value: null, status: "offline", at: 1 });
  });

  test("a connection slice replaces that connection's entities in place", () => {
    const { store, send } = fakeHub();
    const [a, b] = [connection("a"), connection("b")];
    send(sync([thing("a.one", {}), thing("b.one", {}), thing("b.two", {})], [a, b]));
    const renamed = { ...b, name: "Bee", status: "error" as const };
    send({ type: "connection", id: "b", connection: renamed, entities: [thing("b.three", {}), thing("b.one", { x: 1 })], pages: [] });
    expect(store.getState().order).toEqual(["a.one", "b.three", "b.one"]);
    expect(store.getState().entities["b.two"]).toBeUndefined();
    expect(store.getState().entities["b.one"]?.state?.value).toEqual({ x: 1 });
    expect(store.getState().connections).toEqual([a, renamed]);

    send({ type: "connection", id: "a", connection: null, entities: [], pages: [] });
    expect(store.getState().order).toEqual(["b.three", "b.one"]);
    expect(store.getState().connections).toEqual([renamed]);

    send({ type: "connection", id: "c", connection: connection("c"), entities: [thing("c.one", {})], pages: [] });
    expect(store.getState().order).toEqual(["b.three", "b.one", "c.one"]);
    expect(store.getState().connections.map((c) => c.id)).toEqual(["b", "c"]);
  });

  test("each plugin's UI comes with its connections", () => {
    const { store, send } = fakeHub();
    const ui = { entry: "/plugins/tapo/ui/index-1a.js", css: ["/plugins/tapo/ui/index-2b.css"] };
    const tapo = { ...connection("tapo"), ui };
    send(sync([], [tapo, { ...connection("tapo_2"), ui }, connection("k8s")]));
    expect(store.getState().uis).toEqual({ tapo: ui });

    const rebuilt = { entry: "/plugins/k8s/ui/index-3c.js", css: [] };
    send({ type: "connection", id: "k8s", connection: { ...connection("k8s"), ui: rebuilt }, entities: [], pages: [] });
    expect(store.getState().uis).toEqual({ tapo: ui, k8s: rebuilt });

    send({ type: "connection", id: "tapo", connection: null, entities: [], pages: [] });
    send({ type: "connection", id: "tapo_2", connection: null, entities: [], pages: [] });
    expect(store.getState().uis).toEqual({ k8s: rebuilt });
  });

  test("pages come with sync; a connection slice replaces its own in place", () => {
    const { store, send } = fakeHub();
    const [a, b] = [connection("a"), connection("b")];
    send({ ...sync([], [a, b]), pages: [page("a.one"), page("b.one"), page("b.two"), page("a.two")] });
    expect(store.getState().pages.map((p) => p.id)).toEqual(["a.one", "b.one", "b.two", "a.two"]);

    send({ type: "connection", id: "b", connection: b, entities: [], pages: [page("b.three")] });
    expect(store.getState().pages.map((p) => p.id)).toEqual(["a.one", "b.three", "a.two"]);

    send({ type: "connection", id: "a", connection: a, entities: [], pages: [] });
    expect(store.getState().pages.map((p) => p.id)).toEqual(["b.three"]);

    send({ type: "connection", id: "c", connection: connection("c"), entities: [], pages: [page("c.one")] });
    send({ type: "connection", id: "b", connection: null, entities: [], pages: [] });
    expect(store.getState().pages.map((p) => p.id)).toEqual(["c.one"]);
  });

  test("a query is a call whose failure shows no notice", async () => {
    const { store, calls } = fakeHub();
    const done = store.getState().query("k8s.cpu", { connection: "k8s", hours: 6 });
    expect(calls[0]?.op).toBe("k8s.cpu");
    calls[0]?.reject();
    await expect(done).rejects.toThrow("nope");
    expect(store.getState().notices).toEqual([]);
  });

  test("a call says the person agreed only when the caller says so", () => {
    const { store, calls } = fakeHub();
    void store.getState().call("automation.run", { automation: "automation.a" }).catch(() => undefined);
    void store.getState().call("automation.delete", { automation: "automation.a" }, undefined, true).catch(() => undefined);
    expect(calls.map((c) => c.confirmed)).toEqual([false, true]);
  });

  test("pending pairings come on the pairing channel", () => {
    const { store, send } = fakeHub();
    expect(store.getState().pending).toBeNull();
    const pending = [{ code: "123456", name: "TV", created_at: 1, expires_at: 2 }];
    send({ type: "channel", channel: "pairing", pending });
    expect(store.getState().pending).toEqual(pending);
    send({ type: "channel", channel: "other", pending: [] });
    expect(store.getState().pending).toEqual(pending);
  });

  test("locale switches messages", () => {
    const { store } = fakeHub();
    store.getState().setLocale("el");
    expect(store.getState().t("light.brightness")).toBe("Φωτεινότητα");
  });

  test("a watched topic is sent again after hello and when its connection runs anew", () => {
    const { store, send, sent } = fakeHub();
    send(sync([], [connection("spotify")]));
    const frames: unknown[] = [];
    store.getState().watch("spotify.spectrum", "spotify.pc", (m) => frames.push((m as { bands?: unknown }).bands));
    const watch = { type: "channel", channel: "spotify.spectrum", do: "watch", topic: "spotify.pc" };
    expect(sent).toEqual([watch]);

    send({ type: "hello", client: { id: "c", name: "phone", role: "owner", created_at: 0, last_seen_at: null }, version: "1", locale: "en" });
    send({ type: "connection", id: "spotify", connection: connection("spotify"), entities: [], pages: [] });
    expect(sent).toEqual([watch, watch, watch]);

    send({ type: "channel", channel: "spotify.spectrum", topic: "spotify.pc", bands: [9] });
    expect(frames).toEqual([[9]]);
  });

  test("a hidden page unwatches its topics", () => {
    const { store, sent } = fakeHub();
    store.getState().watch("spotify.spectrum", "spotify.pc", () => undefined);

    store.getState().setHidden(true);

    expect(sent.at(-1)).toEqual({ type: "channel", channel: "spotify.spectrum", do: "unwatch", topic: "spotify.pc" });
  });
});
