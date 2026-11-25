// The chat's voice: the browser's own speech recognition and synthesis. Recognition needs a
// secure page (the tailnet https address) and, on Android, Chrome.
import type { Locale } from "@shelter/sdk";

/** The BCP 47 tag the speech engines get for a UI language. */
const speechTag = (locale: Locale) => (locale === "el" ? "el-GR" : "en-US");

// The Web Speech API isn't in TypeScript's DOM types; this is the part we use.
interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: RecognitionEvent) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function canListen(): boolean {
  return window.isSecureContext !== false && recognitionCtor() !== null;
}

export interface Listening {
  /** Stop listening and deliver what was heard (through `done`). */
  finish(): void;
  /** Stop listening and drop it. */
  cancel(): void;
}

interface ListenHandlers {
  /** What was heard so far (changes while the person speaks). */
  heard(text: string): void;
  /** The person stopped: `text` is what they said ("" if nothing was caught). */
  done(text: string): void;
  /** "denied" when the microphone isn't allowed; anything else is a recognition failure. */
  failed(reason: "denied" | "error"): void;
}

/** Listen for one utterance. Ends by itself when the person stops speaking. */
export function listen(
  locale: Locale,
  handlers: ListenHandlers,
): Listening | null {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = speechTag(locale);
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let text = "";
  let over = false;
  rec.onresult = (ev) => {
    let all = "";
    for (let i = 0; i < ev.results.length; i++)
      all += ev.results[i]?.[0].transcript ?? "";
    text = all.trim();
    handlers.heard(text);
  };
  rec.onerror = (ev) => {
    if (over) return;
    if (ev.error === "no-speech" || ev.error === "aborted") return; // onend reports it
    over = true;
    handlers.failed(
      ev.error === "not-allowed" || ev.error === "service-not-allowed"
        ? "denied"
        : "error",
    );
  };
  rec.onend = () => {
    if (over) return;
    over = true;
    handlers.done(text);
  };
  try {
    rec.start();
  } catch {
    return null;
  }
  return {
    finish() {
      if (!over) rec.stop(); // ends with a final result, then onend reports it
    },
    cancel() {
      if (over) return;
      over = true;
      rec.abort();
    },
  };
}

export function speak(text: string, locale: Locale): void {
  const synth = window.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === "undefined") return;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  const tag = speechTag(locale);
  utterance.lang = tag;
  const voice = synth
    .getVoices()
    .find((v) => v.lang.replace("_", "-").startsWith(tag.slice(0, 2)));
  if (voice) utterance.voice = voice;
  synth.speak(utterance);
}

export function stopSpeaking(): void {
  window.speechSynthesis?.cancel();
}
