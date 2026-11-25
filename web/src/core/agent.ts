// The conversation with the assistant: what was asked, what it did, what it said. It runs on
// the `chat` channel of the running agent connection (architecture §7.1): requests go out, the
// run's events and the client's status come back, and a confirmation is the hub's request.
import { create } from "zustand";
import { plainText, type ChannelMessage, type ConnectionOut, type Locale } from "@shelter/sdk";
import type {
  AgentEvent,
  AgentMessage,
  AgentRequest,
  AgentRunOut,
  ConfirmAnswer,
  Reason,
  RunOutcome,
  Shown,
  Step,
} from "./agent.gen";
import type { Translate } from "./i18n";

const AGENT_PLUGIN = "agent";
const CHAT = "chat";
const READ_ALOUD_KEY = "shelter.readAloud";

/** A tool call. Only a saved run has its `result`: the live event does not carry it. */
export type ChatStep = Pick<Step, "call" | "target" | "op" | "args" | "status" | "error"> & { result?: string | null };

export interface Confirm {
  /** The hub's id of its request, which the answer names. */
  request: number;
  call: string;
  target: string | null;
  op: string;
  args: Record<string, unknown>;
  description: string;
}

export interface ChatTurn {
  key: string; // ours; sent as the request id and echoed back as `request`
  run: string | null; // the hub's id, once it started
  request: string;
  spoken: boolean;
  aloud: boolean; // the reply is read out when it arrives
  text: string;
  steps: ChatStep[];
  shown: Shown[];
  confirm: Confirm | null; // waiting for the person
  outcome: RunOutcome | null; // null while it runs
  error: string | null;
}

export interface AgentInfo {
  available: boolean;
  /** Why this client may not ask, while it may not. */
  reason: Reason | null;
  /** For owners. */
  model: string | null;
}

/** No agent connection runs. */
const OFF: AgentInfo = { available: false, reason: null, model: null };

export interface AgentState {
  /** The running agent connection whose channel the store uses; null when none runs. */
  connection: string | null;
  /** null until the hub said whether this client may use the assistant. */
  info: AgentInfo | null;
  /** The conversation the next request continues. */
  session: string | null;
  turns: ChatTurn[];
  busy: boolean;
  /** Read every reply aloud, not only answers to spoken requests (this device). */
  readAloud: boolean;
  setReadAloud(on: boolean): void;
  /** Open the channel, now and on every socket after this one. */
  open(): void;
  /** False when it couldn't be sent (offline, no agent, or a request is still running). */
  send(text: string, spoken?: boolean): boolean;
  decide(approve: boolean): void;
  cancel(): void;
  /** False when it couldn't be sent. */
  newChat(): boolean;
  /** Every message the hub sends on the channel; `id` marks the hub's request. */
  handle(message: AgentMessage, id?: number | null): void;
  /** The connections the hub lists: the store uses the first running agent connection. */
  setConnections(connections: ConnectionOut[]): void;
  /** A new socket said hello: it has no channels open. */
  connected(): void;
  disconnected(): void;
}

interface Deps {
  /** Send a message on the socket; false when not connected. */
  send(message: ChannelMessage): boolean;
  locale(): Locale;
  /** Read a reply aloud (requests that were spoken, or all of them with read-aloud on). */
  speak?(text: string, locale: Locale): void;
  stopSpeaking?(): void;
}

/** The agent connection the chat talks to: the first one running. */
export function agentConnection(connections: ConnectionOut[]): string | null {
  return connections.find((c) => c.plugin === AGENT_PLUGIN && c.status === "running")?.id ?? null;
}

/** The chat channel of the agent connection `connection`. */
export function agentChannel(connection: string | null): string | null {
  return connection === null ? null : `${connection}.${CHAT}`;
}

/** Why the assistant is off for this client: the hub's reason, in words for a guest. */
export function offText(info: AgentInfo, t: Translate): string {
  if (info.reason?.code === "permission_denied") return t("chat.off.guests");
  if (!info.reason) return t("chat.off.disabled");
  return t("chat.off.unavailable", { message: info.reason.message });
}

function savedReadAloud(): boolean {
  try {
    return localStorage.getItem(READ_ALOUD_KEY) === "1";
  } catch {
    return false;
  }
}

/** A saved request, drawn like one that just ran. */
export function fromRun(run: AgentRunOut): ChatTurn {
  return {
    key: run.id,
    run: run.id,
    request: run.request,
    spoken: run.spoken,
    aloud: false,
    text: run.reply,
    steps: run.steps,
    shown: run.shown,
    confirm: null,
    outcome: run.outcome,
    error: run.error || null,
  };
}

export function createAgentStore(deps: Deps) {
  return create<AgentState>()((set, get) => {
    const update = (match: (t: ChatTurn) => boolean, change: (t: ChatTurn) => ChatTurn) =>
      set({ turns: get().turns.map((t) => (match(t) ? change(t) : t)) });

    let seq = 0;
    let known = false; // the hub listed its connections once
    let wanted = false; // a view uses the assistant: keep the channel open
    let ready = false; // the current socket said hello
    let opened = false; // on the current socket and connection
    const channel = () => agentChannel(get().connection);
    // The first message on a socket opens the channel; an empty one asks only for the status.
    const post = (body: AgentRequest | Record<string, never>): boolean => {
      const name = channel();
      if (name === null) return false;
      const sent = deps.send({ type: "channel", channel: name, ...body });
      if (sent) opened = true;
      return sent;
    };
    // The hub stops a run when its socket drops or its connection stops; what it did is in the
    // saved run.
    const lost = () => {
      opened = false;
      if (!get().busy) return;
      update((t) => t.outcome === null, (t) => ({ ...t, confirm: null, outcome: "error", error: "offline" }));
      set({ busy: false });
    };

    const event = (message: AgentEvent, id: number | null) => {
      const mine = (t: ChatTurn) => (message.run ? t.run === message.run : t.key === message.request);
      switch (message.event) {
        case "started":
          update((t) => t.key === message.request, (t) => ({ ...t, run: message.run }));
          if (message.session) set({ session: message.session });
          break;
        case "text":
          update(mine, (t) => ({ ...t, text: t.text + (message.text ?? "") }));
          break;
        case "step": {
          const step: ChatStep = {
            call: message.call ?? "",
            target: message.target,
            op: message.op ?? "",
            args: message.args ?? {},
            status: message.status ?? "running",
            error: message.error,
          };
          update(mine, (t) => ({
            ...t,
            // Text written before a tool call is a separate line from what follows.
            text: t.text && !t.text.endsWith("\n") ? `${t.text}\n` : t.text,
            confirm: t.confirm?.call === step.call ? null : t.confirm,
            steps: t.steps.some((s) => s.call === step.call)
              ? t.steps.map((s) => (s.call === step.call ? step : s))
              : [...t.steps, step],
          }));
          break;
        }
        case "confirm": {
          // Without the request's id there is no answering it; the hub's wait denies the call.
          if (id === null) break;
          const confirm: Confirm = {
            request: id,
            call: message.call ?? "",
            target: message.target,
            op: message.op ?? "",
            args: message.args ?? {},
            description: message.description ?? "",
          };
          update(mine, (t) => ({ ...t, confirm }));
          break;
        }
        case "show":
          update(mine, (t) => ({ ...t, shown: [...t.shown, { entities: message.entities ?? [] }] }));
          break;
        case "done": {
          const turn = get().turns.find(mine);
          if (!turn) break;
          const text = (message.answer ?? turn.text).trim();
          update(mine, (t) => ({ ...t, text, confirm: null, outcome: message.outcome ?? "error", error: message.error }));
          set({ busy: false });
          if (turn.aloud && message.outcome === "ok" && text) deps.speak?.(plainText(text), deps.locale());
          break;
        }
      }
    };

    return {
      connection: null,
      info: null,
      session: null,
      turns: [],
      busy: false,
      readAloud: savedReadAloud(),

      setReadAloud(on) {
        try {
          localStorage.setItem(READ_ALOUD_KEY, on ? "1" : "0");
        } catch {
          // Private mode: for this visit only.
        }
        if (!on) deps.stopSpeaking?.();
        set({ readAloud: on });
      },

      open() {
        wanted = true;
        // Before hello, `connected` opens it.
        if (ready && !opened) post({});
      },

      send(text, spoken = false) {
        const request = text.trim();
        if (!request || get().busy) return false;
        wanted = true;
        const key = `${Date.now().toString(36)}-${++seq}`;
        const aloud = spoken || get().readAloud;
        if (!post({ do: "ask", text: request, request: key, spoken, aloud })) return false;
        const turn: ChatTurn = {
          key,
          run: null,
          request,
          spoken,
          aloud,
          text: "",
          steps: [],
          shown: [],
          confirm: null,
          outcome: null,
          error: null,
        };
        set({ turns: [...get().turns, turn], busy: true });
        return true;
      },

      decide(approve) {
        const name = channel();
        const turn = get().turns.find((t) => t.confirm);
        if (!turn?.confirm || name === null) return;
        const answer: ConfirmAnswer = { approve };
        deps.send({ type: "channel", channel: name, reply: turn.confirm.request, ...answer });
        update((t) => t === turn, (t) => ({ ...t, confirm: null }));
      },

      cancel() {
        const turn = get().turns.find((t) => t.outcome === null && t.run);
        if (turn?.run) post({ do: "cancel", run: turn.run });
      },

      newChat() {
        // The hub keeps the conversation while a request runs.
        if (get().busy || !post({ do: "new" })) return false;
        set({ turns: [] });
        return true;
      },

      handle(message, id = null) {
        if (message.event !== "status") {
          event(message, id);
          return;
        }
        const { available, reason, model, session, runs } = message;
        // A run in progress here is newer than what the hub has saved.
        if (get().busy) set({ info: { available, reason, model }, session });
        else set({ info: { available, reason, model }, session, turns: runs.map(fromRun) });
      },

      setConnections(connections) {
        const connection = agentConnection(connections);
        if (known && connection === get().connection) return;
        known = true;
        lost();
        set({ connection, info: connection === null ? OFF : null, session: null });
        if (wanted && ready) post({});
      },

      connected() {
        ready = true;
        // A request sent before hello opened it already.
        if (wanted && !opened) post({});
      },

      disconnected() {
        ready = false;
        lost();
      },
    };
  });
}
