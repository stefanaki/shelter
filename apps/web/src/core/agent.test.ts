import { afterEach, describe, expect, test, vi } from "vitest";
import { createAgentStore, offText } from "./agent";
import type { AgentEvent, AgentRunOut, AgentStatus } from "./agent.gen";
import { translator } from "./i18n";
import { connection } from "./testing";

const EMPTY: Omit<AgentEvent, "run" | "event"> = {
  answer: null,
  args: null,
  call: null,
  description: null,
  entities: null,
  error: null,
  input_tokens: null,
  op: null,
  outcome: null,
  output_tokens: null,
  request: null,
  session: null,
  status: null,
  target: null,
  text: null,
};

const AGENT = connection("agent");

const STATUS: AgentStatus = {
  event: "status",
  available: true,
  reason: null,
  model: "m",
  session: "s1",
  runs: [],
};

function setup() {
  const sent: Record<string, unknown>[] = [];
  const spoken: string[] = [];
  let online = true;
  const store = createAgentStore({
    send: (msg) => {
      if (online) sent.push(msg);
      return online;
    },
    locale: () => "el",
    speak: (text) => spoken.push(text),
  });
  store.getState().setConnections([connection("tapo"), AGENT]);
  store.getState().connected(); // the socket said hello
  let runs = 0; // each request gets its own run id, as on the hub
  const hub = (
    event: AgentEvent["event"],
    extra: Partial<AgentEvent> = {},
    id: number | null = null,
  ) =>
    store.getState().handle({ ...EMPTY, run: `r${runs}`, event, ...extra }, id);
  const start = (text: string, spokenRequest = false) => {
    expect(store.getState().send(text, spokenRequest)).toBe(true);
    const key = sent[sent.length - 1]!.request as string;
    store.getState().handle({
      ...EMPTY,
      run: `r${++runs}`,
      event: "started",
      request: key,
      session: "s1",
    });
    return key;
  };
  return {
    store,
    sent,
    spoken,
    hub,
    start,
    offline: () => (online = false),
    online: () => (online = true),
  };
}

afterEach(() => vi.restoreAllMocks());

describe("assistant conversation", () => {
  test("a request goes out on the agent channel and shows its steps, then the answer", () => {
    const { store, sent, hub, start } = setup();
    start("  dim the lights ");
    expect(sent[0]).toMatchObject({
      type: "channel",
      channel: "agent.chat",
      do: "ask",
      text: "dim the lights",
      spoken: false,
      aloud: false,
    });
    expect(sent[0]).not.toHaveProperty("locale");
    expect(store.getState().busy).toBe(true);
    expect(store.getState().session).toBe("s1");
    expect(store.getState().send("another")).toBe(false); // one at a time

    hub("text", { text: "Let me " });
    hub("text", { text: "do that." });
    hub("step", {
      call: "c1",
      target: "t.a",
      op: "light.set",
      args: { brightness: 25 },
      status: "running",
    });
    hub("step", {
      call: "c1",
      target: "t.a",
      op: "light.set",
      args: { brightness: 25 },
      status: "ok",
    });
    hub("show", { entities: ["t.a"] });
    hub("text", { text: "Done." });
    let turn = store.getState().turns[0]!;
    expect(turn.text).toBe("Let me do that.\nDone.");
    expect(turn.steps).toEqual([
      {
        call: "c1",
        target: "t.a",
        op: "light.set",
        args: { brightness: 25 },
        status: "ok",
        error: null,
      },
    ]);
    expect(turn.shown).toEqual([{ entities: ["t.a"] }]);
    expect(turn.outcome).toBeNull();

    hub("done", { outcome: "ok", answer: "Let me do that.\nDone." });
    turn = store.getState().turns[0]!;
    expect(turn.outcome).toBe("ok");
    expect(store.getState().busy).toBe(false);
  });

  test("a confirmation waits for the person and is answered once", () => {
    const { store, sent, hub, start } = setup();
    start("reset");
    const confirm = {
      call: "c9",
      target: "k8s.pod",
      op: "k8s.restart",
      args: { name: "x" },
      description: "Restart it",
    };
    hub("confirm", confirm); // not a request: nothing could answer it
    expect(store.getState().turns[0]!.confirm).toBeNull();
    hub("confirm", confirm, 7);
    expect(store.getState().turns[0]!.confirm).toMatchObject({
      request: 7,
      call: "c9",
      target: "k8s.pod",
      op: "k8s.restart",
    });
    store.getState().decide(true);
    expect(sent[1]).toEqual({
      type: "channel",
      channel: "agent.chat",
      reply: 7,
      approve: true,
    });
    expect(store.getState().turns[0]!.confirm).toBeNull();
    store.getState().decide(true);
    expect(sent).toHaveLength(2);
  });

  test("spoken requests get spoken answers; typed ones and failures don't", () => {
    const { store, spoken, hub, start } = setup();
    start("τι ώρα είναι", true);
    hub("done", { outcome: "ok", answer: "Είναι εννιά." });
    start("typed");
    hub("done", { outcome: "ok", answer: "Typed reply." });
    start("spoken but failed", true);
    hub("done", {
      outcome: "error",
      error: "the model took too long to answer",
      answer: "",
    });
    expect(spoken).toEqual(["Είναι εννιά."]);
    expect(store.getState().turns[2]).toMatchObject({
      outcome: "error",
      error: "the model took too long to answer",
    });
  });

  test("with read-aloud on, typed requests are answered aloud too, and the hub is told", () => {
    const { store, sent, spoken, hub, start } = setup();
    store.getState().setReadAloud(true);
    start("typed");
    expect(sent[0]).toMatchObject({ spoken: false, aloud: true });
    hub("done", { outcome: "ok", answer: "**Done**, both lights." });
    expect(spoken).toEqual(["Done, both lights."]); // without the Markdown
    store.getState().setReadAloud(false);
    start("typed again");
    expect(sent[1]).toMatchObject({ spoken: false, aloud: false });
    hub("done", { outcome: "ok", answer: "Quiet." });
    expect(spoken).toHaveLength(1);
  });

  test("a refused request, a cancel, and a lost connection all end the turn", () => {
    const { store, sent, hub, start, offline } = setup();
    store.getState().send("hello");
    const key = sent[0]!.request as string;
    store.getState().handle({
      ...EMPTY,
      run: "",
      event: "done",
      request: key,
      outcome: "error",
      error: "busy",
    });
    expect(store.getState().turns[0]).toMatchObject({
      outcome: "error",
      error: "busy",
    });
    expect(store.getState().busy).toBe(false);

    start("long one");
    store.getState().cancel();
    expect(sent[sent.length - 1]).toEqual({
      type: "channel",
      channel: "agent.chat",
      do: "cancel",
      run: "r1",
    });
    hub("done", { outcome: "cancelled", answer: "" });
    expect(store.getState().turns[1]!.outcome).toBe("cancelled");

    start("then the wifi drops");
    store.getState().disconnected();
    expect(store.getState().turns[2]).toMatchObject({
      outcome: "error",
      error: "offline",
    });
    offline();
    expect(store.getState().send("while offline")).toBe(false);
    expect(store.getState().turns).toHaveLength(3);
  });

  test("the status restores the saved conversation, and a new chat clears it", () => {
    const { store, sent } = setup();
    const run: AgentRunOut = {
      id: "r0",
      session: "s1",
      client: "c",
      role: "owner",
      model: "m",
      started_at: 1,
      duration: 2,
      outcome: "ok",
      error: "",
      spoken: false,
      request: "earlier",
      reply: "Earlier reply.",
      steps: [],
      shown: [],
      input_tokens: 1,
      output_tokens: 1,
    };
    store.getState().open();
    expect(sent).toEqual([{ type: "channel", channel: "agent.chat" }]);
    store.getState().open(); // open already on this socket
    expect(sent).toHaveLength(1);

    store.getState().handle({ ...STATUS, runs: [run] });
    expect(store.getState().info).toEqual({
      available: true,
      reason: null,
      model: "m",
    });
    expect(
      store.getState().turns.map((t) => [t.request, t.text, t.outcome]),
    ).toEqual([["earlier", "Earlier reply.", "ok"]]);

    expect(store.getState().newChat()).toBe(true);
    expect(sent[1]).toEqual({
      type: "channel",
      channel: "agent.chat",
      do: "new",
    });
    expect(store.getState().turns).toEqual([]);
    store.getState().handle({ ...STATUS, session: "s2" });
    expect(store.getState().session).toBe("s2");
  });

  test("a new chat waits while a request runs, and a status then keeps the request", () => {
    const { store, sent, start } = setup();
    start("still going");
    expect(store.getState().newChat()).toBe(false);
    expect(sent).toHaveLength(1);
    store.getState().handle(STATUS);
    expect(store.getState().turns.map((t) => t.request)).toEqual([
      "still going",
    ]);
  });

  test("each new socket opens the channel once, after its hello, once a view asked for it", () => {
    const { store, sent, offline, online } = setup();
    store.getState().disconnected();
    store.getState().connected(); // nothing asked for the assistant yet
    expect(sent).toEqual([]);

    // The app's order: the socket opens, a view opens the channel, then hello arrives.
    store.getState().disconnected();
    store.getState().open();
    expect(sent).toEqual([]);
    store.getState().connected();
    store.getState().open();
    expect(sent).toEqual([{ type: "channel", channel: "agent.chat" }]);

    store.getState().disconnected();
    store.getState().connected();
    expect(sent).toHaveLength(2);

    // A request sent before hello opened the channel: hello sends nothing more.
    store.getState().disconnected();
    store.getState().send("quick");
    store.getState().connected();
    expect(sent.map((m) => m.do)).toEqual([undefined, undefined, "ask"]);

    offline();
    store.getState().disconnected();
    store.getState().connected(); // could not be sent: tried again on the next socket
    online();
    store.getState().disconnected();
    store.getState().connected();
    expect(sent).toHaveLength(4);
  });

  test("a refusal arrives as the status's reason", () => {
    const { store } = setup();
    const reason = {
      code: "permission_denied",
      message: "the assistant is for owners only",
    };
    store.getState().handle({
      ...STATUS,
      available: false,
      reason,
      model: null,
      session: null,
    });
    expect(store.getState().info).toEqual({
      available: false,
      reason,
      model: null,
    });
    expect(offText(store.getState().info!, translator("en"))).toBe(
      "The assistant is only for the home's owners.",
    );
  });

  test("the store follows the running agent connection; with none, the assistant is off", () => {
    const { store, sent, start } = setup();
    store.getState().open();
    start("long one");
    expect(sent.map((m) => m.channel)).toEqual(["agent.chat", "agent.chat"]);

    // The connection stops: its run ends here, and nothing more goes out.
    store
      .getState()
      .setConnections([connection("agent", { status: "stopped" })]);
    expect(store.getState().turns[0]).toMatchObject({
      outcome: "error",
      error: "offline",
    });
    expect(store.getState().info).toEqual({
      available: false,
      reason: null,
      model: null,
    });
    expect(offText(store.getState().info!, translator("en"))).toBe(
      "The assistant is switched off on this hub.",
    );
    expect(store.getState().send("anyone there?")).toBe(false);
    expect(sent).toHaveLength(2);

    // Another one runs: its channel opens, and its status tells what this client may do.
    store.getState().setConnections([connection("agent_lab"), AGENT]);
    expect(store.getState().info).toBeNull();
    expect(sent[2]).toEqual({ type: "channel", channel: "agent_lab.chat" });
    store.getState().setConnections([connection("agent_lab"), AGENT]);
    expect(sent).toHaveLength(3);
  });
});
