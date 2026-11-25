// The chat's turns: a request with what the agent did and said, from a saved run or built up
// from the run's events as they arrive.
import type {
  AgentEvent,
  AgentRunOut,
  RunOutcome,
  Shown,
  Step,
} from "./agent.gen";

/** A tool call. Only a saved run has its `result`: the live event does not carry it. */
export type ChatStep = Pick<
  Step,
  "call" | "target" | "op" | "args" | "status" | "error"
> & { result?: string | null };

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

/** Whether `message` is about `turn`: a refused request has no run yet, only its key. */
export function isFor(turn: ChatTurn, message: AgentEvent): boolean {
  return message.run ? turn.run === message.run : turn.key === message.request;
}

/** `turns` after the run's event `message`; `id` is the hub's request id of a `confirm`. */
export function withEvent(
  turns: ChatTurn[],
  message: AgentEvent,
  id: number | null,
): ChatTurn[] {
  const change = (
    match: (t: ChatTurn) => boolean,
    changed: (t: ChatTurn) => ChatTurn,
  ) => turns.map((t) => (match(t) ? changed(t) : t));
  const mine = (t: ChatTurn) => isFor(t, message);
  switch (message.event) {
    case "started":
      return change(
        (t) => t.key === message.request,
        (t) => ({ ...t, run: message.run }),
      );
    case "text":
      return change(mine, (t) => ({
        ...t,
        text: t.text + (message.text ?? ""),
      }));
    case "step": {
      const step: ChatStep = {
        call: message.call ?? "",
        target: message.target,
        op: message.op ?? "",
        args: message.args ?? {},
        status: message.status ?? "running",
        error: message.error,
      };
      return change(mine, (t) => ({
        ...t,
        // Text written before a tool call is a separate line from what follows.
        text: t.text && !t.text.endsWith("\n") ? `${t.text}\n` : t.text,
        confirm: t.confirm?.call === step.call ? null : t.confirm,
        steps: t.steps.some((s) => s.call === step.call)
          ? t.steps.map((s) => (s.call === step.call ? step : s))
          : [...t.steps, step],
      }));
    }
    case "confirm": {
      // Without the request's id there is no answering it; the hub's wait denies the call.
      if (id === null) return turns;
      const confirm: Confirm = {
        request: id,
        call: message.call ?? "",
        target: message.target,
        op: message.op ?? "",
        args: message.args ?? {},
        description: message.description ?? "",
      };
      return change(mine, (t) => ({ ...t, confirm }));
    }
    case "show":
      return change(mine, (t) => ({
        ...t,
        shown: [...t.shown, { entities: message.entities ?? [] }],
      }));
    case "done":
      return change(mine, (t) => ({
        ...t,
        text: (message.answer ?? t.text).trim(),
        confirm: null,
        outcome: message.outcome ?? "error",
        error: message.error,
      }));
  }
}
