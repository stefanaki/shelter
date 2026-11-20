// The assistant on the phone: type or speak a request, watch what it does, approve what
// needs approving. Replies can carry live components (a page, entity cards).
import { Check, LoaderCircle, Mic, Minus, SendHorizontal, Volume2, VolumeX, X } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { cx, Markdown, Pressable, stepLabel } from "@shelter/sdk";
import { EntityCard } from "../host/Slot";
import { offText, type ChatStep, type ChatTurn } from "../core/agent";
import { useAgent, useHub } from "../core/hub";
import type { MessageKey } from "../core/i18n";
import { canListen, listen, stopSpeaking, type Listening } from "../core/speech";

export { stepLabel };

const TRY: MessageKey[] = ["chat.try.lights", "chat.try.play", "chat.try.show"];

export function Chat() {
  const t = useHub((s) => s.t);
  const online = useHub((s) => s.status === "online");
  const info = useAgent((s) => s.info);
  const turns = useAgent((s) => s.turns);
  const busy = useAgent((s) => s.busy);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (online) useAgent.getState().open();
  }, [online]);
  useEffect(() => () => stopSpeaking(), []);
  // Keep the newest step in view while a reply grows.
  const last = turns[turns.length - 1];
  const size = last ? last.text.length + last.steps.length + last.shown.length + (last.confirm ? 1 : 0) : 0;
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [turns.length, size]);

  if (!info) return <p className="p-6 text-center text-muted-foreground">{t("conn.connecting")}</p>;
  if (!info.available) {
    return (
      <section className="flex min-h-full flex-col gap-4">
        <h1 className="text-xl font-semibold">{t("chat.title")}</h1>
        <p className="text-muted-foreground">{offText(info, t)}</p>
      </section>
    );
  }

  const newChat = () => {
    if (!useAgent.getState().newChat()) useHub.getState().notify(t("error.offline"));
  };

  return (
    <section className="flex min-h-full flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">{t("chat.title")}</h1>
        <div className="flex gap-2">
          <ReadAloud />
          {turns.length > 0 && (
            <Pressable className="button" disabled={busy} onPress={newChat}>
              {t("chat.new")}
            </Pressable>
          )}
        </div>
      </div>
      {turns.length === 0 ? (
        <div className="flex flex-col gap-3">
          <p className="text-muted-foreground">{t("chat.hint")}</p>
          <div className="chips">
            {TRY.map((key) => (
              <Pressable key={key} className="chip" onPress={() => useAgent.getState().send(t(key))}>
                {t(key)}
              </Pressable>
            ))}
          </div>
        </div>
      ) : (
        turns.map((turn) => <Turn key={turn.key} turn={turn} />)
      )}
      <div ref={end} className="h-px scroll-mb-24" />
      <Composer />
    </section>
  );
}

// Memoized: the agent store keeps unchanged turns, so a streamed token re-renders one turn.
export const Turn = memo(function Turn({ turn }: { turn: ChatTurn }) {
  const t = useHub((s) => s.t);
  const running = turn.outcome === null;
  const problem =
    turn.outcome === "limit"
      ? t("chat.limit")
      : turn.outcome === "cancelled"
        ? t("chat.stopped")
        : turn.outcome === "error"
          ? turn.error === "offline"
            ? t("error.offline")
            : t("chat.failed", { message: turn.error ?? "" })
          : null;
  return (
    <article className="flex flex-col gap-3">
      <p className="ml-auto w-fit max-w-md break-words rounded-2xl rounded-br-sm bg-accent px-4 py-2">{turn.request}</p>
      <div className="flex flex-col gap-3" aria-busy={running}>
        {turn.steps.length > 0 && (
          <ul className="flex list-none flex-col gap-1.5 text-sm text-muted-foreground">
            {turn.steps.map((step) => (
              <Step key={step.call} step={step} />
            ))}
          </ul>
        )}
        {turn.shown.map((shown, i) => (
          <div key={i} className="grid gap-4 sm:grid-cols-2" data-shown>
            {shown.entities.map((id) => (
              <EntityCard key={id} entityId={id} />
            ))}
          </div>
        ))}
        {turn.confirm && (
          <div className="flex flex-col gap-3 rounded-lg border border-warning bg-accent p-4" role="alertdialog" aria-label={t("chat.confirm")}>
            <strong>{t("chat.confirm")}</strong>
            <p>{turn.confirm.description}</p>
            <p className="break-all font-mono text-xs text-muted-foreground">{summary(turn.confirm.operation, turn.confirm.args)}</p>
            <div className="flex flex-wrap gap-2">
              <Pressable className="button primary" onPress={() => useAgent.getState().decide(true)}>
                {t("chat.allow")}
              </Pressable>
              <Pressable className="button" onPress={() => useAgent.getState().decide(false)}>
                {t("chat.deny")}
              </Pressable>
            </div>
          </div>
        )}
        {turn.text && (
          <div className="break-words">
            <Markdown source={turn.text} />
          </div>
        )}
        {running && !turn.confirm && !turn.text && (
          <p className="animate-pulse text-sm text-muted-foreground" role="status">
            {t("chat.working")}
          </p>
        )}
        {problem && <p className="text-sm text-destructive">{problem}</p>}
      </div>
    </article>
  );
});

function Step({ step }: { step: ChatStep }) {
  const t = useHub((s) => s.t);
  // Re-renders only when the label changes.
  const label = useHub((s) => stepLabel({ action: step.operation, args: step.args }, s.entities));
  const Mark = { running: LoaderCircle, ok: Check, failed: X, denied: Minus }[step.status];
  return (
    <li className="group flex gap-2" data-status={step.status}>
      <span className="flex h-5 w-4 flex-none items-center justify-center group-data-[status=failed]:text-destructive group-data-[status=ok]:text-success group-data-[status=running]:animate-spin" aria-hidden>
        <Mark className="h-3.5 w-3.5" />
      </span>
      <span>
        <span className="break-words">{label}</span>
        {step.status === "denied" && <span className="block text-xs text-muted-foreground">{t("chat.denied")}</span>}
        {step.status === "failed" && step.error && <span className="block text-xs text-muted-foreground">{step.error}</span>}
      </span>
    </li>
  );
}

function summary(operation: string, args: Record<string, unknown>): string {
  const rest = Object.keys(args).length ? ` ${JSON.stringify(args)}` : "";
  return `${operation}${rest}`;
}

const STOP_GRACE_MS = 1000;

function Composer() {
  const t = useHub((s) => s.t);
  const busy = useAgent((s) => s.busy);
  const [draft, setDraft] = useState("");
  const [listening, setListening] = useState<Listening | null>(null);
  const [mic] = useState(canListen);
  const busySince = useRef(0);
  useEffect(() => {
    if (busy) busySince.current = Date.now();
  }, [busy]);
  useEffect(() => () => listening?.cancel(), [listening]);

  const submit = (text: string, spoken: boolean) => {
    if (useAgent.getState().send(text, spoken)) setDraft("");
    else if (text.trim() && !useAgent.getState().busy) useHub.getState().notify(t("error.offline"));
  };

  const toggleMic = () => {
    if (listening) {
      listening.finish(); // sends what was heard, through `done`
      return;
    }
    stopSpeaking();
    const session = listen(useHub.getState().locale, {
      heard: setDraft,
      done: (text) => {
        setListening(null);
        if (text) submit(text, true);
      },
      failed: (reason) => {
        setListening(null);
        useHub.getState().notify(t(reason === "denied" ? "chat.micDenied" : "chat.micFailed"));
      },
    });
    if (session) setListening(session);
    else useHub.getState().notify(t("chat.micFailed"));
  };

  // Stop takes the Send button's place when a request starts. A tap meant for Send (or for
  // the mic, as speech recognition finishes by itself) must not cancel the request.
  const stop = () => {
    if (Date.now() - busySince.current >= STOP_GRACE_MS) useAgent.getState().cancel();
  };

  return (
    <form
      className="sticky bottom-0 z-10 mx-auto mt-auto flex w-full max-w-2xl items-center gap-2 rounded-full border bg-card py-1.5 pl-4 pr-1.5 shadow-lg [&_input]:min-w-0 [&_input]:flex-1 [&_input]:bg-transparent [&_input]:text-base [&_input]:outline-none [&_input]:placeholder:text-muted-foreground"
      onSubmit={(e) => {
        e.preventDefault();
        if (!listening) submit(draft, false);
      }}
    >
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={listening ? t("chat.listening") : t("chat.placeholder")}
        aria-label={t("chat.placeholder")}
        maxLength={2000}
        enterKeyHint="send"
        autoComplete="off"
        readOnly={!!listening}
      />
      {mic && !busy && (
        <button
          type="button"
          className={cx("flex h-10 w-10 flex-none items-center justify-center rounded-full", listening ? "bg-destructive text-destructive-foreground" : "bg-secondary text-secondary-foreground")}
          aria-label={t(listening ? "chat.micStop" : "chat.mic")}
          aria-pressed={!!listening}
          onClick={toggleMic}
        >
          <Mic size="1.3em" aria-hidden />
        </button>
      )}
      {busy ? (
        <button type="button" className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-secondary text-secondary-foreground disabled:opacity-40" aria-label={t("chat.stop")} onClick={stop}>
          <span className="block h-3.5 w-3.5 rounded-sm bg-current" />
        </button>
      ) : (
        !listening && (
          <button type="submit" className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40" aria-label={t("chat.send")} disabled={!draft.trim()}>
            <SendHorizontal size="1.3em" aria-hidden />
          </button>
        )
      )}
    </form>
  );
}

function ReadAloud() {
  const t = useHub((s) => s.t);
  const on = useAgent((s) => s.readAloud);
  return (
    <Pressable
      className="button chat-aloud"
      active={on}
      label={t("chat.readAloud")}
      onPress={() => useAgent.getState().setReadAloud(!on)}
    >
      {on ? <Volume2 size="1.3em" aria-hidden /> : <VolumeX size="1.3em" aria-hidden />} {t("chat.aloud")}
    </Pressable>
  );
}
