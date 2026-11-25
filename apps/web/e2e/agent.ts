// The agent connection's side of the fake hub: the `chat` channel's status with the saved runs,
// a scripted run for each request, and the history operations, which are for owners. The saved runs outlive a socket, as
// the hub's store does.
import type {
  AgentEvent,
  AgentRunOut,
  AgentStatus,
  ConversationOut,
  Fact,
} from "../src/core/agent.gen";
import type {
  ChannelMessage,
  HubMessage,
  JsonValue,
  Role,
} from "../../../packages/ui/src/wire.gen";
import { NOW, type Answer } from "./admin";

export const AGENT_CHANNEL = "agent.chat";
/** A channel of another connection: the shell must not take its messages for the agent's. */
const OTHER_CHANNEL = "other.chat";
const SESSION = "s1";
/** The hub's id of its confirmation request, which the answer names. */
const CONFIRM_ID = 41;

/** A request that drops the socket while it runs. */
export const DROP = "Drop the line";

const CONVERSATIONS: ConversationOut[] = [
  {
    id: SESSION,
    client: "c1",
    client_name: "Test device",
    created_at: NOW - 7200,
    last_at: NOW - 7000,
    title: "Dim the lights for a film",
    runs: 2,
  },
];

const FACTS: Fact[] = [
  {
    id: "1",
    text: "The cat is called Miso and must not be let onto the balcony at night",
    created_at: NOW - 86400,
    run: null,
  },
];

const OPERATIONS: Record<string, JsonValue> = {
  "agent.facts": FACTS,
  "agent.conversations": CONVERSATIONS,
  "agent.forget": null,
  "agent.delete_conversation": null,
};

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

const TURN_OFF = {
  call: "c1",
  target: "fixture.desk",
  op: "fixture.light.set",
  args: { on: false },
};

export function savedRun(
  id: string,
  request: string,
  extra: Partial<AgentRunOut> = {},
): AgentRunOut {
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

/** The agent of one hub, across its sockets, as the agent connection's channel answers:
 * a status on the opening message and on `new`, a scripted run for each request. */
export class FakeAgent {
  /** The runs of the client's conversation. */
  private runs: AgentRunOut[];
  private session: string | null;
  private seq = 0;

  constructor(runs: AgentRunOut[]) {
    this.runs = [...runs];
    this.session = runs.length ? SESSION : null;
  }

  /** A socket's side of the channel: `send` to the client, `drop` to close its socket. */
  socket(
    send: (message: HubMessage) => void,
    drop: () => void,
  ): (message: ChannelMessage) => void {
    let opened = false;
    let waiting: { run: string; request: string } | null = null;
    const event = (
      run: string,
      kind: AgentEvent["event"],
      extra: Partial<AgentEvent> = {},
      id: number | null = null,
    ) =>
      send({
        type: "channel",
        channel: AGENT_CHANNEL,
        id,
        ...EMPTY,
        run,
        event: kind,
        ...extra,
      });
    const status = () => {
      const body: AgentStatus = {
        event: "status",
        available: true,
        reason: null,
        model: "qwen3:14b",
        session: this.session,
        runs: this.runs,
      };
      send({ type: "channel", channel: AGENT_CHANNEL, ...body });
    };
    const finish = (outcome: "ok" | "cancelled", answer: string) => {
      if (!waiting) return;
      const { run, request } = waiting;
      waiting = null;
      event(run, "done", { outcome, answer });
      this.runs.push(savedRun(run, request, { outcome, reply: answer }));
    };

    return (message) => {
      // The first message on a socket opens the channel, whatever else it asks.
      if (!opened) {
        opened = true;
        status();
      }
      if (message.reply === CONFIRM_ID && waiting) {
        const approved = message.approve === true;
        event(waiting.run, "step", {
          ...TURN_OFF,
          status: approved ? "ok" : "denied",
        });
        finish(
          "ok",
          approved ? "The desk lamp is off." : "I left the desk lamp on.",
        );
        return;
      }
      if (message.do === "cancel") return finish("cancelled", "");
      if (message.do === "new") {
        this.session = null;
        this.runs = [];
        return status();
      }
      if (message.do !== "ask") return;
      const run = `live${++this.seq}`;
      const request = String(message.text);
      this.session ??= SESSION;
      event(run, "started", {
        request: String(message.request),
        session: this.session,
      });
      send({
        type: "channel",
        channel: OTHER_CHANNEL,
        ...EMPTY,
        run,
        event: "text",
        text: "Not for the chat.",
      });
      if (request === DROP) {
        // A closed socket cancels its run, which the agent saves.
        this.runs.push(savedRun(run, request, { outcome: "cancelled" }));
        drop();
        return;
      }
      waiting = { run, request };
      event(
        run,
        "confirm",
        { ...TURN_OFF, description: "Turn off the desk lamp" },
        CONFIRM_ID,
      );
    };
  }

  /** The answer to one of the agent connection's operations; null for one it lacks. */
  call(op: string, role: Role): Answer | null {
    if (!(op in OPERATIONS)) return null;
    if (role !== "owner")
      return {
        error: {
          code: "permission_denied",
          message: `${op} is for owners`,
          issues: [],
        },
      };
    return { result: OPERATIONS[op] ?? null };
  }
}
