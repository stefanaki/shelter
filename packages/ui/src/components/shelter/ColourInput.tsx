import { useEffect, useId, useRef, type RefObject } from "react";
import { cn } from "../../lib/utils";
import { FOCUS_RING } from "../../lib/utils";

/** Calls `onPick` with a colour input's value once its picker closes. React's onChange
 * fires on every move; the native change event fires on the close. */
export function usePicked(
  input: RefObject<HTMLInputElement | null>,
  onPick: (colour: string) => void,
) {
  const picked = useRef(onPick);
  picked.current = onPick;
  useEffect(() => {
    const node = input.current;
    if (!node) return;
    const change = () => picked.current(node.value);
    node.addEventListener("change", change);
    return () => node.removeEventListener("change", change);
  }, [input]);
}

interface ColourInputProps {
  label: string;
  /** #rrggbb; a new value resets the picker. */
  value: string;
  onPick(colour: string): void;
  disabled?: boolean;
}

export function ColourInput({
  label,
  value,
  onPick,
  disabled,
}: ColourInputProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  usePicked(input, onPick);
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
        ref={input}
        type="color"
        defaultValue={value}
        disabled={disabled}
        className={cn(
          "h-8 w-12 cursor-pointer rounded-md border bg-transparent p-0.5 disabled:opacity-50",
          FOCUS_RING,
        )}
      />
    </div>
  );
}
