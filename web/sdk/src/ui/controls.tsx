// Controls that work with touch, mouse, and the TV remote (spatial navigation).
import { useFocusable } from "@noriginmedia/norigin-spatial-navigation";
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
  /** Keep pressing while held down (touch or mouse): volume, arrows. */
  repeat?: boolean;
}

export const REPEAT_DELAY_MS = 400;
export const REPEAT_EVERY_MS = 150;

/** Press on pointer down, then again every REPEAT_EVERY_MS while held. The click that
 * follows the pointer up is swallowed; keyboard and remote presses still go through. */
function useRepeat(onPress: () => void, enabled: boolean) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pressedByPointer = useRef(false);
  const latest = useRef(onPress);
  latest.current = onPress;
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  useEffect(() => {
    if (!enabled) stop();
  }, [enabled]);
  if (!enabled) return {};
  return {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      pressedByPointer.current = true;
      latest.current();
      const tick = () => {
        latest.current();
        timer.current = setTimeout(tick, REPEAT_EVERY_MS);
      };
      stop();
      timer.current = setTimeout(tick, REPEAT_DELAY_MS);
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onLostPointerCapture: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(), // long press on Android
    onClick: () => {
      if (pressedByPointer.current) pressedByPointer.current = false;
      else latest.current();
    },
  };
}

export function Pressable({
  onPress,
  children,
  className,
  disabled,
  active,
  label,
  focusKey,
  repeat,
}: PressableProps) {
  const repeating = useRepeat(onPress, !!repeat && !disabled);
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
        repeat && "repeat",
      )}
      disabled={disabled}
      aria-pressed={active}
      aria-label={label}
      onClick={onPress}
      {...repeating}
    >
      {children}
    </button>
  );
}

export function Switch(props: {
  on: boolean;
  onToggle(): void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <Pressable
      className="switch"
      active={props.on}
      disabled={props.disabled}
      label={props.label}
      onPress={props.onToggle}
    >
      <span className="switch-knob" />
    </Pressable>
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
  swatch?: string; // a color to show instead of text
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
          className={cx("chip", c.swatch && "swatch")}
          active={props.selected === c.id}
          disabled={props.disabled}
          label={c.swatch ? c.label : undefined}
          onPress={() => props.onSelect(c.id)}
        >
          {c.swatch ? <span className="swatch-dot" style={{ background: c.swatch }} /> : c.label}
        </Pressable>
      ))}
    </div>
  );
}

export { cx };
