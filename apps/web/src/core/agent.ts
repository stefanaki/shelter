import { create } from "zustand";
import {
  plainText,
  type ChannelMessage,
  type ConnectionOut,
  type Locale,
} from "@shelter/sdk";
import type {
  AgentEvent,
  AgentMessage,
  AgentRequest,
  ConfirmAnswer,
  Reason,
} from "./agent.gen";
import type { Translate } from "./i18n";
import { fromRun, isFor, withEvent, type ChatTurn } from "./turns";

const AGENT_PLUGIN = "agent";
const CHAT = "chat";
const READ_ALOUD_KEY = "shelter.readAloud";

interface AgentInfo {
  available: boolean;
  reason: Reason | null;
  model: string | null;
}

const NO_AGENT: AgentInfo = { available: false, reason: null, model: null };

interface AgentState {
  connection: string | null;
  info: AgentInfo | null;
  session: string | null;
  turns: ChatTurn[];
  busy: boolean;
  readAloud: boolean;
  setReadAloud(on: boolean): void;
  open(): void;
  send(text: string, spoken?: boolean): boolean;
  decide(approve: boolean): void;
  cancel(): void;
  newChat(): boolean;
  handle(message: AgentMessage, id?: number | null): void;
  setConnections(connections: ConnectionOut[]): void;
  connected(): void;
  disconnected(): void;
}

interface Deps {
  send(message: ChannelMessage): boolean;
  locale(): Locale;
  speak?(text: string, locale: Locale): void;
  stopSpeaking?(): void;
}

export function agentConnection(connections: ConnectionOut[]): string | null {
  return (
    connections.find((c) => c.plugin === AGENT_PLUGIN && c.status === "running")
      ?.id ?? null
  );
}

export function agentChannel(connection: string | null): string | null {
  return connection === null ? null : `${connection}.${CHAT}`;
}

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

export function createAgentStore(deps: Deps) {
  return create<AgentState>()((set, get) => {
    const update = (
      match: (t: ChatTurn) => boolean,
      change: (t: ChatTurn) => ChatTurn,
    ) => set({ turns: get().turns.map((t) => (match(t) ? change(t) : t)) });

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
      update(
        (t) => t.outcome === null,
        (t) => ({ ...t, confirm: null, outcome: "error", error: "offline" }),
      );
      set({ busy: false });
    };

    const event = (message: AgentEvent, id: number | null) => {
      const turns = withEvent(get().turns, message, id);
      set({ turns });
      if (message.event === "started" && message.session)
        set({ session: message.session });
      if (message.event !== "done") return;
      const turn = turns.find((t) => isFor(t, message));
      if (!turn) return;
      set({ busy: false });
      if (turn.aloud && message.outcome === "ok" && turn.text)
        deps.speak?.(plainText(turn.text), deps.locale());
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
        if (!post({ do: "ask", text: request, request: key, spoken, aloud }))
          return false;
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
        deps.send({
          type: "channel",
          channel: name,
          reply: turn.confirm.request,
          ...answer,
        });
        update(
          (t) => t === turn,
          (t) => ({ ...t, confirm: null }),
        );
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
        else
          set({
            info: { available, reason, model },
            session,
            turns: runs.map(fromRun),
          });
      },

      setConnections(connections) {
        const connection = agentConnection(connections);
        if (known && connection === get().connection) return;
        known = true;
        lost();
        set({
          connection,
          info: connection === null ? NO_AGENT : null,
          session: null,
        });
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
