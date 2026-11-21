// A colour picker that reports once the person has picked, not on every move: for a device
// with no colour presets.
import { useEffect, useId, useMemo, useRef } from "react";
import { cn } from "../../lib/utils";
import { FOCUS_RING, mergeRefs, useTvFocus } from "./focus";

export interface ColourInputProps {
  label: string;
  /** #rrggbb; a new value resets the picker. */
  value: string;
  onPick(colour: string): void;
  disabled?: boolean;
}

export function ColourInput({ label, value, onPick, disabled }: ColourInputProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const focus = useTvFocus<HTMLInputElement>({ disabled });
  const refs = useMemo(() => mergeRefs(input, focus.ref), [focus.ref]);
  useEffect(() => {
    const node = input.current;
    if (!node) return;
    // React's onChange fires on every move; the native event fires when the picker closes.
    const picked = () => pick.current(node.value);
    node.addEventListener("change", picked);
    return () => node.removeEventListener("change", picked);
  }, []);
  useEffect(() => {
    if (input.current) input.current.value = value;
  }, [value]);
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 text-sm">
      <label htmlFor={id} className="truncate">
        {label}
      </label>
      <input
        id={id}
        ref={refs}
        {...focus.focusProps}
        type="color"
        defaultValue={value}
        disabled={disabled}
        className={cn("h-8 w-12 cursor-pointer rounded-md border bg-transparent p-0.5 disabled:opacity-50", FOCUS_RING)}
      />
    </div>
  );
}
