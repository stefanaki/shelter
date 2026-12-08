import { describe, expect, test } from "vitest";
import type { ClientOut, EventMessage, Role } from "@shelter/sdk";
import {
  bundle,
  connection,
  fakeHub,
  state,
  synced,
  thing,
  type Thing,
} from "./testing";

const flush = () => new Promise((r) => setTimeout(r, 0));
const client = (role: Role): ClientOut => ({
  id: "c",
  name: "phone",
  role,
  created_at: 0,
  last_seen_at: null,
});

function hub(
  things: Thing[],
  connections = [connection("t")],
  role: Role = "owner",
) {
  const fake = fakeHub();
  fake.send({
    type: "hello",
    client: client(role),
    version: "3",
    locale: "en",
  });
  for (const message of synced(things, connections)) fake.send(message);
  return {
    ...fake,
    value: (id: string) => fake.store.getState().entities[id]?.state?.value,
  };
}

describe("hub store", () => {
  test("entities come with sync and their states with state messages", () => {
    const { store, send, value } = hub([
      thing("t.a", { on: false }),
      thing("t.b", null),
    ]);
    expect(store.getState().order).toEqual(["t.a", "t.b"]);
    expect(value("t.a")).toEqual({ on: false });
    expect(store.getState().entities["t.b"]?.state).toBeNull();

    send(state("t.b", { on: true }, "restored"));
    expect(store.getState().entities["t.b"]?.state).toEqual({
      value: { on: true },
      status: "restored",
      at: 1,
    });
  });

  test("a state for an entity the client does not know is dropped", () => {
    const { store, send } = hub([]);
    send(state("t.ghost", { on: true }));
    expect(store.getState().entities).toEqual({});
  });

  test("optimistic change shows at once and stays when the call succeeds", async () => {
    const { store, send, calls, value } = hub([
      thing("t.a", { on: false, brightness: 10 }),
    ]);
    const done = store.getState().call(
      "t.a",
      "test.thing.set",
      { brightness: 80 },
      {
        optimistic: { entityId: "t.a", patch: { on: true, brightness: 80 } },
      },
    );
    expect(value("t.a")).toEqual({ on: true, brightness: 80 });
    expect(calls[0]).toMatchObject({
      target: "t.a",
      op: "test.thing.set",
      args: { brightness: 80 },
    });

    calls[0]?.resolve();
    await done;
    // Still shown until the hub's state arrives...
    expect(value("t.a")).toMatchObject({ brightness: 80 });
    send(state("t.a", { on: true, brightness: 79 }));
    // ...then the hub's value is the truth.
    expect(value("t.a")).toEqual({ on: true, brightness: 79 });
  });

  test("a rename shows its name at once and keeps it until the hub lists it", async () => {
    const { store, send, calls } = hub([thing("t.a", { on: false })]);
    const name = () => store.getState().entities["t.a"]?.name;
    const done = store
      .getState()
      .call(
        "t.a",
        "test.thing.rename",
        { name: "Hall" },
        { optimistic: { entityId: "t.a", name: "Hall" } },
      );
    expect(name()).toBe("Hall");
    calls[0]?.resolve();
    await done;
    send(state("t.a", { on: true }));
    expect(name()).toBe("Hall");
    const renamed = thing("t.a", null, { name: "Hall" }).entity;
    send({
      type: "connection",
      id: "t",
      connection: connection("t"),
      entities: [renamed],
    });
    expect(name()).toBe("Hall");
    send({
      type: "connection",
      id: "t",
      connection: connection("t"),
      entities: [{ ...renamed, name: "Hall lamp" }],
    });
    expect(name()).toBe("Hall lamp");
  });

  test("a failed rename puts the old name back", async () => {
    const { store, calls } = hub([thing("t.a", { on: false })]);
    const done = store
      .getState()
      .call(
        "t.a",
        "test.thing.rename",
        { name: "Hall" },
        { optimistic: { entityId: "t.a", name: "Hall" } },
      );
    calls[0]?.reject();
    await expect(done).rejects.toThrow();
    expect(store.getState().entities["t.a"]?.name).toBe("t.a");
  });

  test("failed call rolls back and tells the user", async () => {
    const { store, calls, value } = hub([thing("t.a", { on: false })]);
    const done = store
      .getState()
      .call(
        "t.a",
        "test.thing.toggle",
        {},
        { optimistic: { entityId: "t.a", patch: { on: true } } },
      );
    calls[0]?.reject();
    await expect(done).rejects.toThrow();
    await flush();
    expect(value("t.a")).toEqual({ on: false });
    expect(store.getState().notices[0]?.text).toContain("nope");
  });

  test("a quiet call's failure rejects and tells the user nothing", async () => {
    const { store, calls } = hub([thing("t.a", { on: false })]);
    const done = store
      .getState()
      .call("t.a", "test.thing.toggle", {}, { quiet: true });
    calls[0]?.reject();
    await expect(done).rejects.toThrow();
    await flush();
    expect(store.getState().notices).toEqual([]);
  });

  test("an item's patch shows over its item, and rolls back alone", async () => {
    const config = (a: number, b: number) => ({
      config: [{ value: a }, { value: b }],
    });
    const { store, calls, value } = hub([thing("t.a", config(1, 2))]);
    const save = (index: number, to: number) =>
      store.getState().call(
        "t.a",
        "test.thing.set",
        {},
        {
          optimistic: {
            entityId: "t.a",
            item: { key: "config", index, patch: { value: to } },
          },
        },
      );
    const first = save(0, 10);
    void save(1, 20);
    expect(value("t.a")).toEqual(config(10, 20));
    calls[0]?.reject();
    await expect(first).rejects.toThrow();
    await flush();
    expect(value("t.a")).toEqual(config(1, 20));
  });

  test("the hub's value is kept apart from the optimistic patches", () => {
    const { store, send, value } = hub([thing("t.a", { on: false })]);
    void store
      .getState()
      .call(
        "t.a",
        "test.thing.toggle",
        {},
        { optimistic: { entityId: "t.a", patch: { on: true } } },
      )
      .catch(() => undefined);
    send({
      type: "sync",
      connections: [connection("t")],
      entities: [thing("t.a").entity],
    });
    expect(value("t.a")).toEqual({ on: true });
  });

  test("a state without a value keeps the optimistic patch off it", () => {
    const { store, send } = hub([thing("t.a", { on: false })]);
    void store
      .getState()
      .call(
        "t.a",
        "test.thing.toggle",
        {},
        { optimistic: { entityId: "t.a", patch: { on: true } } },
      )
      .catch(() => undefined);
    send(state("t.a", null, "offline"));
    expect(store.getState().entities["t.a"]?.state).toEqual({
      value: null,
      status: "offline",
      at: 1,
    });
  });

  test("a connection slice replaces that connection's entities in place", () => {
    const [a, b] = [connection("a"), connection("b")];
    const { store, send } = hub(
      [thing("a.one"), thing("b.one"), thing("b.two")],
      [a, b],
    );
    const renamed = { ...b, name: "Bee", status: "error" as const };
    send({
      type: "connection",
      id: "b",
      connection: renamed,
      entities: [thing("b.three").entity, thing("b.one").entity],
    });
    expect(store.getState().order).toEqual(["a.one", "b.three", "b.one"]);
    expect(store.getState().entities["b.two"]).toBeUndefined();
    expect(store.getState().connections).toEqual([a, renamed]);

    send({ type: "connection", id: "a", connection: null, entities: [] });
    expect(store.getState().order).toEqual(["b.three", "b.one"]);
    expect(store.getState().connections).toEqual([renamed]);

    send({
      type: "connection",
      id: "c",
      connection: connection("c"),
      entities: [thing("c.one").entity],
    });
    expect(store.getState().order).toEqual(["b.three", "b.one", "c.one"]);
    expect(store.getState().connections.map((c) => c.id)).toEqual(["b", "c"]);
  });

  test("a connection slice keeps the known state of each entity it still lists until its next state", () => {
    const { store, send, value } = hub([
      thing("t.a", { on: true }),
      thing("t.b", { on: false }),
    ]);
    send({
      type: "connection",
      id: "t",
      connection: connection("t"),
      entities: [thing("t.a", null, { name: "Lamp" }).entity],
    });
    expect(store.getState().entities["t.a"]).toMatchObject({
      name: "Lamp",
      state: { value: { on: true } },
    });

    send({
      type: "connection",
      id: "t",
      connection: connection("t"),
      entities: [thing("t.a").entity, thing("t.b").entity],
    });
    expect(store.getState().entities["t.b"]?.state).toBeNull();

    send(state("t.a", { on: false }));
    expect(value("t.a")).toEqual({ on: false });
  });

  test("each plugin's UI comes with its connections", () => {
    const ui = bundle("tapo");
    const { store, send } = hub(
      [],
      [
        connection("tapo", { ui }),
        connection("tapo_2", { ui }),
        connection("k8s"),
      ],
    );
    expect(store.getState().uis).toEqual({ tapo: ui, k8s: null });

    const rebuilt = bundle("k8s");
    send({
      type: "connection",
      id: "k8s",
      connection: connection("k8s", { ui: rebuilt }),
      entities: [],
    });
    expect(store.getState().uis).toEqual({ tapo: ui, k8s: rebuilt });

    send({ type: "connection", id: "tapo", connection: null, entities: [] });
    send({ type: "connection", id: "tapo_2", connection: null, entities: [] });
    expect(store.getState().uis).toEqual({ k8s: rebuilt });
  });

  test("a plugin's pages show for each connection of it that runs", () => {
    const k8s = connection("k8s", { ui: bundle("k8s", ["cluster", "nodes"]) });
    const jellyfin = connection("jellyfin", {
      ui: bundle("jellyfin", ["library"]),
    });
    const { store, send } = hub([], [k8s, jellyfin]);
    expect(
      store.getState().pages.map((p) => [p.id, p.connection, p.page.id]),
    ).toEqual([
      ["k8s.cluster", "k8s", "cluster"],
      ["k8s.nodes", "k8s", "nodes"],
      ["jellyfin.library", "jellyfin", "library"],
    ]);

    send({
      type: "connection",
      id: "k8s",
      connection: { ...k8s, status: "error" },
      entities: [],
    });
    expect(store.getState().pages.map((p) => p.id)).toEqual([
      "jellyfin.library",
    ]);

    const second = connection("jellyfin_2", {
      name: "Den",
      ui: bundle("jellyfin", ["library"]),
    });
    send({
      type: "connection",
      id: "jellyfin_2",
      connection: second,
      entities: [],
    });
    expect(store.getState().pages.map((p) => [p.id, p.of])).toEqual([
      ["jellyfin.library", "jellyfin"],
      ["jellyfin_2.library", "Den"],
    ]);
  });

  test("a guest sees only the pages for guests", () => {
    const news = connection("news", {
      ui: bundle("news", ["guest-feed", "sources"]),
    });
    expect(
      hub([], [news], "guest")
        .store.getState()
        .pages.map((p) => p.id),
    ).toEqual(["news.guest-feed"]);
    expect(
      hub([], [news], "owner")
        .store.getState()
        .pages.map((p) => p.id),
    ).toEqual(["news.guest-feed", "news.sources"]);
  });

  test("a call names its target and says the person agreed only when the caller says so", () => {
    const { store, calls } = fakeHub();
    void store
      .getState()
      .call("automations", "automations.run", { automation: "a" })
      .catch(() => undefined);
    void store
      .getState()
      .call(
        "automations",
        "automations.delete",
        { automation: "a" },
        { confirmed: true },
      )
      .catch(() => undefined);
    expect(calls.map((c) => [c.target, c.op, c.confirmed])).toEqual([
      ["automations", "automations.run", false],
      ["automations", "automations.delete", true],
    ]);
  });

  test("a query is a call whose failure shows no notice", async () => {
    const { store, calls } = fakeHub();
    const done = store.getState().query("k8s", "k8s.cpu", { hours: 6 });
    expect(calls[0]).toMatchObject({
      target: "k8s",
      op: "k8s.cpu",
      args: { hours: 6 },
    });
    calls[0]?.reject();
    await expect(done).rejects.toThrow("nope");
    expect(store.getState().notices).toEqual([]);
  });

  test("events go to each watcher until it stops", () => {
    const { store, send } = hub([thing("t.button")]);
    const seen: EventMessage[] = [];
    const stop = store.getState().watchEvents((event) => seen.push(event));
    const pressed: EventMessage = {
      type: "event",
      entity: "t.button",
      event: "demo.pressed",
      data: { clicks: 2 },
    };
    send(pressed);
    stop();
    send(pressed);
    expect(seen).toEqual([pressed]);
  });

  test("pending pairings come on the pairing channel", () => {
    const { store, send } = fakeHub();
    expect(store.getState().pending).toBeNull();
    const pending = [
      { code: "123456", name: "TV", created_at: 1, expires_at: 2 },
    ];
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
    const { store, send, sent } = hub([], [connection("spotify")]);
    const frames: unknown[] = [];
    store
      .getState()
      .watch("spotify.spectrum", "spotify.pc", (m) => frames.push(m.bands));
    const watch = {
      type: "channel",
      channel: "spotify.spectrum",
      do: "watch",
      topic: "spotify.pc",
    };
    expect(sent).toEqual([watch]);

    send({
      type: "hello",
      client: client("owner"),
      version: "3",
      locale: "en",
    });
    send({
      type: "connection",
      id: "spotify",
      connection: connection("spotify"),
      entities: [],
    });
    expect(sent).toEqual([watch, watch, watch]);

    send({
      type: "channel",
      channel: "spotify.spectrum",
      topic: "spotify.pc",
      bands: [9],
    });
    expect(frames).toEqual([[9]]);
  });

  test("a hidden page unwatches its topics", () => {
    const { store, sent } = fakeHub();
    store.getState().watch("spotify.spectrum", "spotify.pc", () => undefined);

    store.getState().setHidden(true);

    expect(sent.at(-1)).toEqual({
      type: "channel",
      channel: "spotify.spectrum",
      do: "unwatch",
      topic: "spotify.pc",
    });
  });
});
