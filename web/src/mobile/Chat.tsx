// The assistant on the phone: type or speak a request, watch what it does, approve what
// needs approving. Replies can carry live components (a page, entity cards).
import { memo, useEffect, useRef, useState } from "react";
import { cx, Pressable, stepLabel } from "@shelter/sdk";
import { RichText } from "@shelter/sdk";
import { EntityCard } from "../host/Slot";
import type { ChatStep, ChatTurn } from "../core/agent";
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
    if (online) void useAgent.getState().load();
  }, [online]);
  useEffect(() => () => stopSpeaking(), []);
  // Keep the newest step in view while a reply grows.
  const last = turns[turns.length - 1];
  const size = last ? last.text.length + last.steps.length + last.shown.length + (last.confirm ? 1 : 0) : 0;
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [turns.length, size]);

  if (!info) return <p className="muted center">{t("conn.connecting")}</p>;
  if (!info.available) {
    return (
      <section className="chat">
        <h1 className="view-title">{t("chat.title")}</h1>
        <p className="muted">{t(`chat.off.${info.reason ?? "disabled"}` as MessageKey)}</p>
      </section>
    );
  }

  const newChat = () =>
    useAgent
      .getState()
      .newChat()
      .catch(() => useHub.getState().notify(t("error.offline")));

  return (
    <section className="chat">
      <div className="chat-head">
        <h1 className="view-title">{t("chat.title")}</h1>
        <div className="chat-head-actions">
          <ReadAloud />
          {turns.length > 0 && (
            <Pressable className="button" disabled={busy} onPress={() => void newChat()}>
              {t("chat.new")}
            </Pressable>
          )}
        </div>
      </div>
      {turns.length === 0 ? (
        <div className="chat-empty">
          <p className="muted">{t("chat.hint")}</p>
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
      <div ref={end} className="chat-end" />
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
    <article className="chat-turn">
      <p className="chat-request">{turn.request}</p>
      <div className="chat-reply" aria-busy={running}>
        {turn.steps.length > 0 && (
          <ul className="chat-steps">
            {turn.steps.map((step) => (
              <Step key={step.call} step={step} />
            ))}
          </ul>
        )}
        {turn.shown.map((shown, i) => (
          <div key={i} className="chat-shown view-row-items">
            {shown.entities.map((id) => (
              <EntityCard key={id} entityId={id} />
            ))}
          </div>
        ))}
        {turn.confirm && (
          <div className="chat-confirm" role="alertdialog" aria-label={t("chat.confirm")}>
            <strong>{t("chat.confirm")}</strong>
            <p>{turn.confirm.description}</p>
            <p className="mono small muted">{summary(turn.confirm.action, turn.confirm.args)}</p>
            <div className="actions">
              <Pressable className="button primary" onPress={() => useAgent.getState().decide(true)}>
                {t("chat.allow")}
              </Pressable>
              <Pressable className="button" onPress={() => useAgent.getState().decide(false)}>
                {t("chat.deny")}
              </Pressable>
            </div>
          </div>
        )}
        {turn.text && <RichText className="chat-text" source={turn.text} />}
        {running && !turn.confirm && !turn.text && (
          <p className="chat-working muted" role="status">
            {t("chat.working")}
          </p>
        )}
        {problem && <p className="chat-problem">{problem}</p>}
      </div>
    </article>
  );
});

function Step({ step }: { step: ChatStep }) {
  const t = useHub((s) => s.t);
  const label = useHub((s) => stepLabel(step, s.entities)); // re-renders only when it changes
  const mark = { running: "…", ok: "✓", failed: "✕", denied: "–" }[step.status];
  return (
    <li className={cx("chat-step", step.status)}>
      <span className="chat-step-mark" aria-hidden>
        {mark}
      </span>
      <span>
        <span className="chat-step-what">{label}</span>
        {step.status === "denied" && <span className="muted small block">{t("chat.denied")}</span>}
        {step.status === "failed" && step.error && <span className="muted small block">{step.error}</span>}
      </span>
    </li>
  );
}

function summary(action: string, args: Record<string, unknown>): string {
  const rest = Object.keys(args).length ? ` ${JSON.stringify(args)}` : "";
  return `${action}${rest}`;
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
      className="chat-composer"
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
          className={cx("chat-round", !!listening && "listening")}
          aria-label={t(listening ? "chat.micStop" : "chat.mic")}
          aria-pressed={!!listening}
          onClick={toggleMic}
        >
          <MicIcon />
        </button>
      )}
      {busy ? (
        <button type="button" className="chat-round" aria-label={t("chat.stop")} onClick={stop}>
          <span className="chat-stop-icon" />
        </button>
      ) : (
        !listening && (
          <button type="submit" className="chat-round primary" aria-label={t("chat.send")} disabled={!draft.trim()}>
            <SendIcon />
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
      <SpeakerIcon on={on} /> {t("chat.aloud")}
    </Pressable>
  );
}

const icon = { width: "1.3em", height: "1.3em", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function MicIcon() {
  return (
    <svg {...icon} aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </svg>
  );
}

function SpeakerIcon({ on }: { on: boolean }) {
  return (
    <svg {...icon} aria-hidden>
      <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" />
      {on ? <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /> : <path d="M16 10l4 4M20 10l-4 4" />}
    </svg>
  );
}

function SendIcon() {
  return (
    <svg {...icon} aria-hidden>
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  );
}
