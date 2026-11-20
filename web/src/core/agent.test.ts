import { afterEach, describe, expect, test, vi } from "vitest";
import { createAgentStore } from "./agent";
import type { AgentMsg } from "@shelter/sdk/v1";

const EMPTY: Omit<AgentMsg, "run" | "event"> = {
  type: "agent",
  action: null,
  args: null,
  call: null,
  description: null,
  error: null,
  input_tokens: null,
  entities: null,
  outcome: null,
  output_tokens: null,
  reply: null,
  request: null,
  session: null,
  status: null,
  text: null,
};

function setup() {
  const sent: Record<string, unknown>[] = [];
  const spoken: string[] = [];
  let online = true;
  const store = createAgentStore({
    send: (msg) => {
      if (online) sent.push(msg as Record<string, unknown>);
      return online;
    },
    locale: () => "el",
    speak: (text) => spoken.push(text),
  });
  let runs = 0; // each request gets its own run id, as on the hub
  const hub = (event: AgentMsg["event"], extra: Partial<AgentMsg> = {}) =>
    store.getState().handle({ ...EMPTY, run: `r${runs}`, event, ...extra });
  const start = (text: string, spokenRequest = false) => {
    expect(store.getState().send(text, spokenRequest)).toBe(true);
    const key = sent[sent.length - 1]!.id as string;
    store.getState().handle({ ...EMPTY, run: `r${++runs}`, event: "started", request: key, session: "s1" });
    return key;
  };
  return { store, sent, spoken, hub, start, offline: () => (online = false) };
}

afterEach(() => vi.restoreAllMocks());

describe("assistant conversation", () => {
  test("a request shows its steps, then the reply", () => {
    const { store, sent, hub, start } = setup();
    start("  dim the lights ");
    expect(sent[0]).toMatchObject({ type: "agent_send", text: "dim the lights", spoken: false, locale: "el" });
    expect(store.getState().busy).toBe(true);
    expect(store.getState().send("another")).toBe(false); // one at a time

    hub("text", { text: "Let me " });
    hub("text", { text: "do that." });
    hub("tool", { call: "c1", action: "light.set", args: { entity: "t.a", brightness: 25 }, status: "running" });
    hub("tool", { call: "c1", action: "light.set", args: { entity: "t.a", brightness: 25 }, status: "ok" });
    hub("show", { entities: ["t.a"] });
    hub("text", { text: "Done." });
    let turn = store.getState().turns[0]!;
    expect(turn.text).toBe("Let me do that.\nDone.");
    expect(turn.steps).toEqual([
      { call: "c1", action: "light.set", args: { entity: "t.a", brightness: 25 }, status: "ok", error: null },
    ]);
    expect(turn.shown).toEqual([{ entities: ["t.a"] }]);
    expect(turn.outcome).toBeNull();

    hub("done", { outcome: "ok", reply: "Let me do that.\nDone." });
    turn = store.getState().turns[0]!;
    expect(turn.outcome).toBe("ok");
    expect(store.getState().busy).toBe(false);
  });

  test("a confirmation waits for the person and is answered once", () => {
    const { store, sent, hub, start } = setup();
    start("reset");
    hub("confirm", { call: "c9", action: "k8s.restart", args: { name: "x" }, description: "Restart it" });
    expect(store.getState().turns[0]!.confirm).toMatchObject({ call: "c9", description: "Restart it" });
    store.getState().decide(true);
    expect(sent[1]).toEqual({ type: "agent_decide", run: "r1", call: "c9", approve: true });
    expect(store.getState().turns[0]!.confirm).toBeNull();
    store.getState().decide(true);
    expect(sent).toHaveLength(2);
  });

  test("spoken requests get spoken replies; typed ones and failures don't", () => {
    const { store, spoken, hub, start } = setup();
    start("τι ώρα είναι", true);
    hub("done", { outcome: "ok", reply: "Είναι εννιά." });
    start("typed");
    hub("done", { outcome: "ok", reply: "Typed reply." });
    start("spoken but failed", true);
    hub("done", { outcome: "error", error: "the model took too long to answer", reply: "" });
    expect(spoken).toEqual(["Είναι εννιά."]);
    expect(store.getState().turns[2]).toMatchObject({ outcome: "error", error: "the model took too long to answer" });
  });

  test("with read-aloud on, typed requests are answered aloud too, and the hub is told", () => {
    const { store, sent, spoken, hub, start } = setup();
    store.getState().setReadAloud(true);
    start("typed");
    expect(sent[0]).toMatchObject({ spoken: false, aloud: true });
    hub("done", { outcome: "ok", reply: "**Done**, both lights." });
    expect(spoken).toEqual(["Done, both lights."]); // without the Markdown
    store.getState().setReadAloud(false);
    start("typed again");
    expect(sent[1]).toMatchObject({ spoken: false, aloud: false });
    hub("done", { outcome: "ok", reply: "Quiet." });
    expect(spoken).toHaveLength(1);
  });

  test("a refused request, a cancel, and a lost connection all end the turn", () => {
    const { store, sent, hub, start, offline } = setup();
    store.getState().send("hello");
    const key = sent[0]!.id as string;
    store.getState().handle({ ...EMPTY, run: "", event: "done", request: key, outcome: "error", error: "busy" });
    expect(store.getState().turns[0]).toMatchObject({ outcome: "error", error: "busy" });
    expect(store.getState().busy).toBe(false);

    start("long one");
    store.getState().cancel();
    expect(sent[sent.length - 1]).toEqual({ type: "agent_cancel", run: "r1" });
    hub("done", { outcome: "cancelled", reply: "" });
    expect(store.getState().turns[1]!.outcome).toBe("cancelled");

    start("then the wifi drops");
    store.getState().disconnected();
    expect(store.getState().turns[2]).toMatchObject({ outcome: "error", error: "offline" });
    offline();
    expect(store.getState().send("while offline")).toBe(false);
    expect(store.getState().turns).toHaveLength(3);
  });

  test("loading restores the saved conversation, and a new chat clears it", async () => {
    const { store } = setup();
    const run = {
      id: "r0", session: "s1", client_id: "c", role: "owner", model: "m", started_at: 1, duration: 2,
      outcome: "ok", error: "", spoken: false, request: "earlier", reply: "Earlier reply.",
      steps: [], shown: [], input_tokens: 1, output_tokens: 1,
    };
    const info = { available: true, reason: null, model: "m", session: "s1", runs: [run] };
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.resolve(new Response(JSON.stringify(info), { status: 200 })));
    await store.getState().load();
    expect(store.getState().info).toEqual({ available: true, reason: null, model: "m" });
    expect(store.getState().turns.map((t) => [t.request, t.text, t.outcome])).toEqual([
      ["earlier", "Earlier reply.", "ok"],
    ]);
    await store.getState().newChat();
    expect(fetch.mock.calls[1]![0]).toBe("/api/agent/session");
    expect(store.getState().turns).toEqual([]);
  });
});
