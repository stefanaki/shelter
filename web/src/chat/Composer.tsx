// The chat's input (docs/ui.md §9): type or speak a request, read replies aloud, send or
// stop.
import {
  MicrophoneIcon,
  SpeakerHighIcon,
  SpeakerXIcon,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@shelter/sdk/lib/utils";
import { useAgent, useHub } from "../core/hub";
import {
  canListen,
  listen,
  stopSpeaking,
  type Listening,
} from "../core/speech";
import {
  PromptInput,
  PromptInputButton,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "./elements/prompt-input";

// Stop takes Send's place when a request starts. A tap meant for Send (or for the mic, as
// speech recognition finishes by itself) must not cancel the request.
const STOP_GRACE_MS = 1000;

export function Composer() {
  const t = useHub((s) => s.t);
  const busy = useAgent((s) => s.busy);
  const aloud = useAgent((s) => s.readAloud);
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
    else if (text.trim() && !useAgent.getState().busy)
      useHub.getState().notify(t("error.offline"));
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
        useHub
          .getState()
          .notify(t(reason === "denied" ? "chat.micDenied" : "chat.micFailed"));
      },
    });
    if (session) setListening(session);
    else useHub.getState().notify(t("chat.micFailed"));
  };

  const stop = () => {
    if (Date.now() - busySince.current >= STOP_GRACE_MS)
      useAgent.getState().cancel();
  };

  return (
    <PromptInput
      onSubmit={({ text }) => {
        if (!listening) submit(text, false);
      }}
    >
      <PromptInputTextarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={listening ? t("chat.listening") : t("chat.placeholder")}
        aria-label={t("chat.placeholder")}
        maxLength={2000}
        enterKeyHint="send"
        autoComplete="off"
        readOnly={!!listening}
      />
      <PromptInputFooter>
        <PromptInputTools>
          {mic && (
            <PromptInputButton
              variant={listening ? "destructive" : "ghost"}
              tooltip={t(listening ? "chat.micStop" : "chat.mic")}
              aria-pressed={!!listening}
              disabled={busy}
              onClick={toggleMic}
            >
              <MicrophoneIcon />
            </PromptInputButton>
          )}
          <PromptInputButton
            tooltip={t("chat.readAloud")}
            aria-pressed={aloud}
            className={cn(aloud && "bg-accent text-accent-foreground")}
            onClick={() => useAgent.getState().setReadAloud(!aloud)}
          >
            {aloud ? <SpeakerHighIcon /> : <SpeakerXIcon />}
          </PromptInputButton>
        </PromptInputTools>
        <PromptInputSubmit
          status={busy ? "streaming" : "ready"}
          tooltip={t(busy ? "chat.stop" : "chat.send")}
          disabled={!busy && (!draft.trim() || !!listening)}
          onStop={stop}
        />
      </PromptInputFooter>
    </PromptInput>
  );
}
