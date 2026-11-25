// The editor's labelled fields, and text inputs for numbers and values that keep a partial
// entry as typed while it does not parse.
import { Input, Label, Stack, Text } from "@shelter/sdk";
import { useId, useState, type ReactNode } from "react";
import { showScalar } from "./describe";
import { parseNumber, parseScalar } from "./triggers";
import type { Scalar } from "./types.gen";

/** A label over its control (given the id to take), with a hint under it, which an error
 * replaces. */
export function Labelled(props: {
  label: string;
  hint?: string;
  error?: string;
  children(id: string): ReactNode;
}) {
  const id = useId();
  return (
    <Stack gap={1.5}>
      <Label htmlFor={id}>{props.label}</Label>
      {props.children(id)}
      {props.error ? (
        <p role="alert" className="text-sm text-destructive">
          {props.error}
        </p>
      ) : (
        props.hint && <Text role="muted">{props.hint}</Text>
      )}
    </Stack>
  );
}

/** Text that follows `shown` when it changes from elsewhere (an item above removed). */
function useTyped(shown: string) {
  const [text, setText] = useState(shown);
  const [sent, setSent] = useState(shown);
  if (shown !== sent) {
    setSent(shown);
    setText(shown);
  }
  return { text, setText, setSent };
}

/** A number, kept as typed until it parses (so "-" can start a negative one), then rounded
 * and held within its bounds; shown as stored on blur if it reads otherwise. */
export function NumberInput(props: {
  id?: string;
  value: number;
  integer?: boolean;
  min?: number;
  max?: number;
  onChange(n: number): void;
}) {
  const { text, setText, setSent } = useTyped(String(props.value));
  return (
    <Input
      id={props.id}
      type="text"
      inputMode={props.integer ? "numeric" : "decimal"}
      value={text}
      // Kept as typed ("4,5") when it reads as the stored value.
      onBlur={() =>
        parseNumber(text) !== props.value && setText(String(props.value))
      }
      onChange={(e) => {
        setText(e.target.value);
        const typed = parseNumber(e.target.value);
        if (typed === null) return;
        const n = Math.min(
          props.max ?? Infinity,
          Math.max(
            props.min ?? -Infinity,
            props.integer ? Math.round(typed) : typed,
          ),
        );
        setSent(String(n));
        props.onChange(n);
      }}
    />
  );
}

/** true, false, a number or text, kept as typed until it parses (so "4." can become 4.5). */
export function ScalarInput(props: {
  id?: string;
  value: Scalar | null;
  label?: string;
  placeholder?: string;
  onChange(v: Scalar | null): void;
}) {
  // Null and "" both read as empty.
  const { text, setText, setSent } = useTyped(showScalar(props.value));
  return (
    <Input
      id={props.id}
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
