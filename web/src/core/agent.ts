// The conversation with the assistant: what was asked, what it did, what it said.
// Requests go out over the hub WebSocket (agent_send); steps come back as `agent` messages.
import { create } from "zustand";
import type { AgentInfoOut, AgentMsg, AgentRunOut, AgentShownOut, AgentStepOut } from "@shelter/sdk/v1";
import { ApiFailure, http } from "@shelter/sdk";
import type { Locale } from "./i18n";
import { plainText } from "@shelter/sdk";

export type ChatStep = Pick<AgentStepOut, "call" | "action" | "args" | "status" | "error">;

export interface Confirm {
  call: string;
  action: string;
  args: Record<string, unknown>;
  description: string;
}

export interface ChatTurn {
  key: string; // ours; sent as the message id and echoed back as `request`
  run: string | null; // the hub's id, once it started
  request: string;
  spoken: boolean;
  aloud: boolean; // the reply is read out when it arrives
  text: string;
  steps: ChatStep[];
  shown: AgentShownOut[];
  confirm: Confirm | null; // waiting for the person
  outcome: AgentRunOut["outcome"] | null; // null while it runs
  error: string | null;
}

export interface AgentState {
  /** null until the hub said whether this client may use the assistant. */
  info: Pick<AgentInfoOut, "available" | "reason" | "model"> | null;
  turns: ChatTurn[];
  busy: boolean;
  /** Read every reply aloud, not only answers to spoken requests (this device). */
  readAloud: boolean;
  setReadAloud(on: boolean): void;
  load(): Promise<void>;
  /** False when it couldn't be sent (offline, or a request is still running). */
  send(text: string, spoken?: boolean): boolean;
  decide(approve: boolean): void;
  cancel(): void;
  newChat(): Promise<void>;
  handle(msg: AgentMsg): void;
  disconnected(): void;
}

interface Deps {
  send(msg: object): boolean;
  locale(): Locale;
  /** Read a reply aloud (requests that were spoken, or all of them with read-aloud on). */
  speak?(text: string, locale: Locale): void;
  stopSpeaking?(): void;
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

    return {
      info: null,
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

      async load() {
        try {
          const info = await http.get<AgentInfoOut>("/api/agent");
          const { available, reason, model } = info;
          // A run in progress here is newer than what the hub has saved.
          if (get().busy) set({ info: { available, reason, model } });
          else set({ info: { available, reason, model }, turns: info.runs.map(fromRun) });
        } catch (err) {
          // A hub without the assistant (older than this page) answers 404: say it's off
          // rather than wait forever. Offline: keep what we have.
          if (err instanceof ApiFailure && err.status === 404) {
            set({ info: { available: false, reason: "disabled", model: null } });
          }
        }
      },

      send(text, spoken = false) {
        const request = text.trim();
        if (!request || get().busy) return false;
        const key = `${Date.now().toString(36)}-${++seq}`;
        const aloud = spoken || get().readAloud;
        const sent = deps.send({ type: "agent_send", id: key, text: request, spoken, aloud, locale: deps.locale() });
        if (!sent) return false;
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
        if (!turn?.confirm) return;
        deps.send({ type: "agent_decide", run: turn.run, call: turn.confirm.call, approve });
        update((t) => t === turn, (t) => ({ ...t, confirm: null }));
      },

      cancel() {
        const turn = get().turns.find((t) => t.outcome === null && t.run);
        if (turn) deps.send({ type: "agent_cancel", run: turn.run });
      },

      async newChat() {
        if (get().busy) return;
        await http.post("/api/agent/session");
        set({ turns: [] });
      },

      handle(msg) {
        const mine = (t: ChatTurn) => (msg.run ? t.run === msg.run : t.key === msg.request);
        switch (msg.event) {
          case "started":
            update((t) => t.key === msg.request, (t) => ({ ...t, run: msg.run }));
            break;
          case "text":
            update(mine, (t) => ({ ...t, text: t.text + (msg.text ?? "") }));
            break;
          case "tool": {
            const step: ChatStep = {
              call: msg.call ?? "",
              action: msg.action ?? "",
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
                action: msg.action ?? "",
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
            const text = (msg.reply ?? turn.text).trim();
            update(mine, (t) => ({ ...t, text, confirm: null, outcome: msg.outcome ?? "error", error: msg.error }));
            set({ busy: false });
            if (turn.aloud && msg.outcome === "ok" && text) deps.speak?.(plainText(text), deps.locale());
            break;
          }
        }
      },

      disconnected() {
        if (!get().busy) return;
        // The hub stops a run when its socket drops; what it did is in the saved run.
        update((t) => t.outcome === null, (t) => ({ ...t, confirm: null, outcome: "error", error: "offline" }));
        set({ busy: false });
      },
    };
  });
}
