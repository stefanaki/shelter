// The agent connection's side of the fake hub: the `chat` channel's status with the saved runs,
// a scripted run for each request, and the conversations. The saved runs outlive a socket, as
// the hub's store does.
import type { AgentEvent, AgentRunOut, AgentStatus, ConversationOut } from "../src/core/agent.gen";
import type { ChannelMessage, HubMessage, JsonValue } from "../sdk/src/wire.gen";
import { NOW } from "./admin";

export const AGENT_CHANNEL = "agent.chat";
/** A channel of another connection: the shell must not take its messages for the agent's. */
const OTHER_CHANNEL = "other.chat";
const SESSION = "s1";
/** The hub's id of its confirmation request, which the answer names. */
const CONFIRM_ID = 41;

/** A request that drops the socket while it runs. */
export const DROP = "Drop the line";

const CONVERSATIONS: ConversationOut[] = [
  { id: SESSION, client: "c1", client_name: "Test device", created_at: NOW - 7200, last_at: NOW - 7000, title: "Dim the lights for a film", runs: 2 },
];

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

const TURN_OFF = { call: "c1", target: "fixture.desk", op: "fixture.light.set", args: { on: false } };

export function savedRun(id: string, request: string, extra: Partial<AgentRunOut> = {}): AgentRunOut {
  return {
    id,
    session: SESSION,
    client: "c1",
    role: "owner",
    model: "qwen3:14b",
    started_at: NOW - 60,
    duration: 1,
    outcome: "ok",
    error: "",
    spoken: false,
    request,
    reply: "",
    steps: [],
    shown: [],
    input_tokens: 0,
    output_tokens: 0,
    ...extra,
  };
}

/** The agent of one hub, across its sockets. */
export class FakeAgent {
  private readonly runs: AgentRunOut[];
  private seq = 0;

  constructor(runs: AgentRunOut[]) {
    this.runs = [...runs];
  }

  /** A socket's side of the channel: `send` to the client, `drop` to close its socket. */
  socket(send: (message: HubMessage) => void, drop: () => void): (message: ChannelMessage) => void {
    let waiting: { run: string; request: string } | null = null;
    const event = (run: string, kind: AgentEvent["event"], extra: Partial<AgentEvent> = {}, id: number | null = null) =>
      send({ type: "channel", channel: AGENT_CHANNEL, id, ...EMPTY, run, event: kind, ...extra });

    return (message) => {
      if (message.reply === CONFIRM_ID && waiting) {
        const { run, request } = waiting;
        waiting = null;
        const approved = message.approve === true;
        const answer = approved ? "The desk lamp is off." : "I left the desk lamp on.";
        event(run, "step", { ...TURN_OFF, status: approved ? "ok" : "denied" });
        event(run, "done", { outcome: "ok", answer });
        this.runs.push(savedRun(run, request, { reply: answer }));
        return;
      }
      const ask = message.do === "ask" ? message : null;
      if (!ask) {
        const status: AgentStatus = { event: "status", available: true, reason: null, model: "qwen3:14b", session: this.runs.length ? SESSION : null, runs: this.runs };
        send({ type: "channel", channel: AGENT_CHANNEL, ...status });
        return;
      }
      const run = `live${++this.seq}`;
      const request = String(ask.text);
      event(run, "started", { request: String(ask.request), session: SESSION });
      send({ type: "channel", channel: OTHER_CHANNEL, ...EMPTY, run, event: "text", text: "Not for the chat." });
      if (request === DROP) {
        this.runs.push(savedRun(run, request, { outcome: "error", error: "the client went away" }));
        drop();
        return;
      }
      waiting = { run, request };
      event(run, "confirm", { ...TURN_OFF, description: "Turn off the desk lamp" }, CONFIRM_ID);
    };
  }

  /** The agent connection's operations, or undefined for one it lacks. */
  call(op: string): JsonValue | undefined {
    if (op === "agent.conversations") return CONVERSATIONS;
    return undefined;
  }
}
