// Controls that work with touch, mouse, and the TV remote (spatial navigation).
import { useFocusable } from "../components/shelter/focus";
import { useEffect, useRef, useState, type ReactNode } from "react";

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

/** On the TV, bring whatever the remote focuses into view. */
export const reveal = (layout: { node?: HTMLElement }) =>
  layout.node?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });

interface PressableProps {
  onPress(): void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  active?: boolean; // selected / on
  label?: string;
  focusKey?: string;
}

export function Pressable({
  onPress,
  children,
  className,
  disabled,
  active,
  label,
  focusKey,
}: PressableProps) {
  const { ref, focused } = useFocusable<object, HTMLButtonElement>({
    focusable: !disabled,
    focusKey,
    onEnterPress: () => onPress(),
    onFocus: reveal,
  });
  return (
    <button
      ref={ref}
      type="button"
      className={cx(
        "pressable",
        className,
        focused && "focused",
        active && "active",
      )}
      disabled={disabled}
      aria-pressed={active}
      aria-label={label}
      onClick={onPress}
    >
      {children}
    </button>
  );
}

/** Sends at most every `everyMs` while it changes, and always the last value. */
function useThrottled(send: (v: number) => void, everyMs = 400) {
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(send);
  latest.current = send;
  useEffect(() => () => clearTimeout(timer.current), []);
  return (v: number) => {
    clearTimeout(timer.current);
    const wait = last.current + everyMs - Date.now();
    const fire = () => {
      last.current = Date.now();
      latest.current(v);
    };
    if (wait <= 0) fire();
    else timer.current = setTimeout(fire, wait);
  };
}

interface SliderProps {
  label: string;
  value: number;
  /** The value doesn't apply right now (e.g. white level while in color mode). */
  inactive?: boolean;
  min: number;
  max: number;
  step: number;
  onCommit(value: number): void;
  format?(value: number): string;
  disabled?: boolean;
  className?: string;
}

export function Slider({
  label,
  value,
  inactive,
  min,
  max,
  step,
  onCommit,
  format,
  disabled,
  className,
}: SliderProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commit = useThrottled(onCommit);
  const shown = draft ?? value;

  const change = (v: number) => {
    const clamped = Math.min(max, Math.max(min, v));
    setDraft(clamped);
    commit(clamped);
    clearTimeout(settle.current);
    settle.current = setTimeout(() => setDraft(null), 1500); // follow the hub again
  };
  useEffect(() => () => clearTimeout(settle.current), []);

  const { ref, focused } = useFocusable<object, HTMLDivElement>({
    focusable: !disabled,
    onFocus: reveal,
    onArrowPress: (direction) => {
      if (direction === "left" || direction === "right") {
        const big = Math.max(step, Math.round((max - min) / 10 / step) * step);
        change(shown + (direction === "right" ? big : -big));
        return false; // adjust, don't move focus
      }
      return true;
    },
  });
  const pct = ((shown - min) / (max - min)) * 100;
  return (
    <div
      ref={ref}
      className={cx(
        "slider",
        className,
        focused && "focused",
        disabled && "disabled",
        inactive && draft === null && "inactive",
      )}
    >
      <div className="slider-head">
        <span>{label}</span>
        <span className="slider-value">
          {inactive && draft === null ? "—" : format ? format(shown) : shown}
        </span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={shown}
        disabled={disabled}
        style={{ "--pct": `${pct}%` } as React.CSSProperties}
        onChange={(e) => change(Number(e.target.value))}
      />
    </div>
  );
}

export interface Choice {
  id: string;
  label: string;
}

export function Chips(props: {
  choices: Choice[];
  selected: string | null;
  onSelect(id: string): void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <div className="chips" role="group" aria-label={props.label}>
      {props.choices.map((c) => (
        <Pressable
          key={c.id}
          className="chip"
          active={props.selected === c.id}
          disabled={props.disabled}
          onPress={() => props.onSelect(c.id)}
        >
          {c.label}
        </Pressable>
      ))}
    </div>
  );
}

export { cx };
