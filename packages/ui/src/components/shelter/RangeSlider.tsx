import { useEffect, useRef, useState, type CSSProperties } from "react";
import { stateOf } from "../../hooks";
import type { Entity } from "../../host";
import type { Range } from "../../wire.gen";
import { cn } from "../../lib/utils";
import { Slider } from "../ui/slider";

/** The colour of its filled part: the theme's `on`, the heat or cold a setpoint keeps, or
 * `idle`, grey, for what is off (a light's brightness while it is off): amber means on (U29). */
export type SliderFill = "on" | "heat" | "cool" | "idle";

// The registry slider fills in `on`; setting it here keeps the registry component as it is.
const FILL_CLASS: Record<SliderFill, string> = {
  on: "",
  heat: "[--on:var(--heat)]",
  cool: "[--on:var(--cool)]",
  idle: "[--on:var(--muted-foreground)]",
};

interface RangeSliderProps {
  entity: Entity;
  /** The state field that holds its `Range`. Without one, or while the state has none, it
   * goes from 0 to 100 (a percent). */
  range?: string;
  label: string;
  value: number | null;
  /** Narrow the entity's range, e.g. leave out a light's 0 (off). */
  min?: number;
  max?: number;
  step?: number;
  onCommit(value: number): void;
  format?(value: number): string;
  disabled?: boolean;
  fill?: SliderFill;
  /** CSS colours, low to high, that the track shows in place of a fill: what the range
   * sets, such as a white light's warm to cool (`kelvinGradient`). */
  track?: readonly string[];
}

// A track drawn in what the range sets: the gradient on the track, no fill over it.
const GRADIENT_CLASS =
  "[&_[data-slot=slider-track]]:bg-(image:--slider-track) [&_[data-slot=slider-range]]:bg-transparent";

const SEND_EVERY_MS = 400;
const SETTLE_MS = 1500;

/** Sends at most every SEND_EVERY_MS while it changes, and always the last value. */
function useThrottled(send: (v: number) => void) {
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(send);
  latest.current = send;
  useEffect(() => () => clearTimeout(timer.current), []);
  return (v: number) => {
    clearTimeout(timer.current);
    const wait = last.current + SEND_EVERY_MS - Date.now();
    const fire = () => {
      last.current = Date.now();
      latest.current(v);
    };
    if (wait <= 0) fire();
    else timer.current = setTimeout(fire, wait);
  };
}

function isRange(value: unknown): value is Range {
  return (
    typeof value === "object" &&
    value !== null &&
    "min" in value &&
    "max" in value &&
    typeof value.min === "number" &&
    typeof value.max === "number"
  );
}

function rangeOf(entity: Entity, field: string | undefined): Range | null {
  if (field === undefined) return null;
  const value = stateOf<Record<string, unknown>>(entity)?.[field];
  return isRange(value) ? value : null;
}

export function RangeSlider({
  entity,
  range,
  label,
  value,
  step = 1,
  onCommit,
  format,
  disabled,
  fill = "on",
  track,
  ...narrow
}: RangeSliderProps) {
  const bounds = rangeOf(entity, range);
  const min = Math.max(bounds?.min ?? 0, narrow.min ?? -Infinity);
  const max = Math.min(bounds?.max ?? 100, narrow.max ?? Infinity);
  const [draft, setDraft] = useState<number | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commit = useThrottled(onCommit);
  useEffect(() => () => clearTimeout(settle.current), []);
  const shown = draft ?? value ?? min;
  const change = (v: number) => {
    const clamped = Math.min(max, Math.max(min, v));
    setDraft(clamped);
    commit(clamped);
    clearTimeout(settle.current);
    settle.current = setTimeout(() => setDraft(null), SETTLE_MS);
  };
  return (
    <div
      data-fill={fill}
      className={cn(
        "flex min-w-0 flex-col gap-2",
        FILL_CLASS[fill],
        track && GRADIENT_CLASS,
      )}
      // The track's colours are data (the range's own), not a style choice.
      style={
        track
          ? ({
              "--slider-track": `linear-gradient(to right, ${track.join(", ")})`,
            } as CSSProperties)
          : undefined
      }
    >
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="truncate">{label}</span>
        <span className="font-mono tabular-nums text-muted-foreground">
          {value === null && draft === null
            ? "—"
            : format
              ? format(shown)
              : shown}
        </span>
      </div>
      <Slider
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={[shown]}
        disabled={disabled}
        onValueChange={([v]) => v !== undefined && change(v)}
      />
    </div>
  );
}
