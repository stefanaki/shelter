// The conversation with the assistant: what was asked, what it did, what it said. It runs
// on the hub's `agent` channel (ARCHITECTURE §5.4): requests go out, the run's events and
// the client's status come back.
import { create } from "zustand";
import type {
  AgentEvent,
  AgentMessage,
  AgentRequest,
  AgentRunOut,
  ChannelMsg,
  ErrorOut,
  RunOutcome,
  Shown,
  Step,
} from "@shelter/sdk";
import type { Locale, Translate } from "./i18n";
import { plainText } from "@shelter/sdk";

export const AGENT_CHANNEL = "agent";

/** A tool call. Only a saved run has its `result`: the live event does not carry it. */
export type ChatStep = Pick<Step, "call" | "operation" | "args" | "status" | "error"> & { result?: string | null };

export interface Confirm {
  call: string;
  operation: string;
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
  reason: ErrorOut | null;
  /** For owners. */
  model: string | null;
}

export interface AgentState {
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
  /** False when it couldn't be sent (offline, or a request is still running). */
  send(text: string, spoken?: boolean): boolean;
  decide(approve: boolean): void;
  cancel(): void;
  /** False when it couldn't be sent. */
  newChat(): boolean;
  /** Every message the hub sends on the channel. */
  handle(msg: AgentMessage): void;
  /** A new socket said hello: it has no channels open. */
  connected(): void;
  disconnected(): void;
}

interface Deps {
  /** Send a message on the socket; false when not connected. */
  send(msg: ChannelMsg): boolean;
  locale(): Locale;
  /** Read a reply aloud (requests that were spoken, or all of them with read-aloud on). */
  speak?(text: string, locale: Locale): void;
  stopSpeaking?(): void;
}

/** Why the assistant is off for this client: the hub's reason, in words for a guest. */
export function offText(info: AgentInfo, t: Translate): string {
  if (info.reason?.code === "permission_denied") return t("chat.off.guests");
  if (!info.reason) return t("chat.off.disabled");
  return t("chat.off.unavailable", { message: info.reason.message });
}

let seq = 0;
const READ_ALOUD_KEY = "shelter.readAloud";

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

    let wanted = false; // a view uses the assistant: keep the channel open
    let ready = false; // the current socket said hello
    let opened = false; // on the current socket
    // The first message on a socket opens the channel; an empty one asks only for the status.
    const post = (body: AgentRequest | Record<string, never>): boolean => {
      const sent = deps.send({ type: "channel", channel: AGENT_CHANNEL, ...body });
      if (sent) opened = true;
      return sent;
    };

    const event = (msg: AgentEvent) => {
      const mine = (t: ChatTurn) => (msg.run ? t.run === msg.run : t.key === msg.request);
      switch (msg.event) {
        case "started":
          update((t) => t.key === msg.request, (t) => ({ ...t, run: msg.run }));
          if (msg.session) set({ session: msg.session });
          break;
        case "text":
          update(mine, (t) => ({ ...t, text: t.text + (msg.text ?? "") }));
          break;
        case "step": {
          const step: ChatStep = {
            call: msg.call ?? "",
            operation: msg.operation ?? "",
            args: msg.args ?? {},
            status: msg.status ?? "running",
            error: msg.error,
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
        case "confirm":
          update(mine, (t) => ({
            ...t,
            confirm: {
              call: msg.call ?? "",
              operation: msg.operation ?? "",
              args: msg.args ?? {},
              description: msg.description ?? "",
            },
          }));
          break;
        case "show":
          update(mine, (t) => ({ ...t, shown: [...t.shown, { entities: msg.entities ?? [] }] }));
          break;
        case "done": {
          const turn = get().turns.find(mine);
          if (!turn) break;
          const text = (msg.answer ?? turn.text).trim();
          update(mine, (t) => ({ ...t, text, confirm: null, outcome: msg.outcome ?? "error", error: msg.error }));
          set({ busy: false });
          if (turn.aloud && msg.outcome === "ok" && text) deps.speak?.(plainText(text), deps.locale());
          break;
        }
      }
    };

    return {
      info: null,
      session: null,
      turns: [],
      busy: false,
      readAloud: savedReadAloud(),

      setReadAloud(on) {
        try {
          localStorage.setItem(READ_ALOUD_KEY, on ? "1" : "0");
        } catch {
          /* private mode: for this visit only */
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
        const turn = get().turns.find((t) => t.confirm && t.run);
        if (!turn?.confirm || !turn.run) return;
        post({ do: "decide", run: turn.run, call: turn.confirm.call, approve });
        update((t) => t === turn, (t) => ({ ...t, confirm: null }));
      },

      cancel() {
        const turn = get().turns.find((t) => t.outcome === null && t.run);
        if (turn) post({ do: "cancel", run: turn.run });
      },

      newChat() {
        // The hub keeps the conversation while a request runs.
        if (get().busy || !post({ do: "new" })) return false;
        set({ turns: [] });
        return true;
      },

      handle(msg) {
        if (msg.event !== "status") {
          event(msg);
          return;
        }
        const { available, reason, model, session, runs } = msg;
        // A run in progress here is newer than what the hub has saved.
        if (get().busy) set({ info: { available, reason, model }, session });
        else set({ info: { available, reason, model }, session, turns: runs.map(fromRun) });
      },

      connected() {
        ready = true;
        // A request sent before hello opened it already.
        if (wanted && !opened) post({});
      },

      disconnected() {
        ready = false;
        opened = false;
        if (!get().busy) return;
        // The hub stops a run when its socket drops; what it did is in the saved run.
        update((t) => t.outcome === null, (t) => ({ ...t, confirm: null, outcome: "error", error: "offline" }));
        set({ busy: false });
      },
    };
  });
}
