// Text inputs for numbers and values, kept as typed while a partial entry does not parse.
import { useState } from "react";
import { showScalar } from "./describe";
import { parseScalar } from "./triggers";
import type { Scalar } from "./types.gen";

const MAX_OFFSET = 240;

/** Minutes, kept as typed so a "-" can start a negative one; shown clamped on blur. */
export function OffsetInput(props: { minutes: number; onChange(minutes: number): void }) {
  const [text, setText] = useState(String(props.minutes));
  const [sent, setSent] = useState(props.minutes);
  // A change from elsewhere (an item above removed): show it.
  if (props.minutes !== sent) {
    setSent(props.minutes);
    setText(String(props.minutes));
  }
  return (
    <input
      type="text"
      inputMode="numeric"
      value={text}
      onBlur={() => setText(String(props.minutes))}
      onChange={(e) => {
        const minutes = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, Math.round(Number(e.target.value) || 0)));
        setText(e.target.value);
        setSent(minutes);
        props.onChange(minutes);
      }}
    />
  );
}

/** A number, kept as typed until it parses (so "-" can start a negative one); shown as stored
 * on blur. */
export function NumberInput(props: { value: number; onChange(n: number): void }) {
  const [text, setText] = useState(String(props.value));
  const [sent, setSent] = useState(props.value);
  // A change from elsewhere (an item above removed): show it.
  if (props.value !== sent) {
    setSent(props.value);
    setText(String(props.value));
  }
  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      onBlur={() => setText(String(props.value))}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseScalar(e.target.value);
        if (typeof n === "number") {
          setSent(n);
          props.onChange(n);
        }
      }}
    />
  );
}

/** true, false, a number or text, kept as typed until it parses (so "4." can become 4.5). */
export function ScalarInput(props: { value: Scalar | null; label?: string; placeholder?: string; onChange(v: Scalar | null): void }) {
  const [text, setText] = useState(showScalar(props.value));
  const [sent, setSent] = useState(showScalar(props.value));
  // A change from elsewhere (an item above removed): show it. Null and "" both read as empty.
  if (showScalar(props.value) !== sent) {
    setSent(showScalar(props.value));
    setText(showScalar(props.value));
  }
  return (
    <input
      type="text"
      aria-label={props.label}
      value={text}
      placeholder={props.placeholder}
      spellCheck={false}
      autoCapitalize="off"
      onChange={(e) => {
        const value = parseScalar(e.target.value);
        setText(e.target.value);
        setSent(showScalar(value));
        props.onChange(value);
      }}
    />
  );
}
