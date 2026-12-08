import { MinusIcon, PlusIcon } from "@phosphor-icons/react";
import {
  Choices,
  FOCUS_RING,
  IconButton,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  Slider,
  cn,
} from "@shelter/sdk";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import type { FieldIds } from "./FieldFrame";
import { useT } from "./i18n";
import { choiceText, nearestStep, numericControl, stepOf } from "./settings";
import type { Expose, Preset } from "./types.gen";

export function NumberControl({
  expose,
  label,
  ids,
  describedBy,
  compact = false,
  text,
  placeholder,
  shown,
  slid,
  invalid,
  disabled,
  saving,
  presets,
  preset,
  onText,
  onStep,
  onSlide,
  onSlid,
  onPreset,
  onBlur,
  onEnter,
}: {
  expose: Expose;
  label: string;
  ids: FieldIds;
  describedBy: string | undefined;
  compact?: boolean;
  text: string;
  placeholder?: string;
  shown: number | null;
  slid: number | null;
  invalid: boolean;
  disabled: boolean;
  saving: boolean;
  presets: readonly Preset[];
  preset: string | null;
  onText(text: string): void;
  onStep(by: 1 | -1): void;
  onSlide(value: number): void;
  onSlid(value: number): void;
  onPreset(value: number | string): void;
  onBlur?(): void;
  onEnter(): void;
}) {
  const t = useT();
  const keyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") onEnter();
    else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      if (!saving) onStep(event.key === "ArrowUp" ? 1 : -1);
    }
  };
  // A phone's number pad has no minus sign.
  const signed = (expose.value_min ?? -1) < 0;
  const input = (
    <InputGroup data-disabled={disabled || undefined} className="w-32 shrink-0">
      <InputGroupInput
        id={ids.control}
        value={text}
        placeholder={placeholder}
        inputMode={signed ? "text" : "decimal"}
        autoComplete="off"
        disabled={disabled}
        readOnly={saving}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="font-mono tabular-nums"
        onChange={(event) => onText(event.target.value)}
        onBlur={onBlur}
        onKeyDown={keyDown}
      />
      {expose.unit && (
        <InputGroupAddon align="inline-end">
          <InputGroupText>{expose.unit}</InputGroupText>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
  return (
    <>
      {compact ? (
        input
      ) : numericControl(expose) === "slider" ? (
        <div className="flex min-w-0 items-center gap-4">
          <NumberSlider
            expose={expose}
            label={label}
            labelId={ids.label}
            value={slid}
            disabled={disabled}
            saving={saving}
            onSlide={onSlide}
            onSlid={onSlid}
          />
          {input}
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <IconButton
            icon={MinusIcon}
            label={t("settings.lower", { name: label })}
            variant="outline"
            repeat
            disabled={
              disabled || (shown !== null && shown === expose.value_min)
            }
            aria-disabled={saving || undefined}
            onClick={() => {
              if (!saving) onStep(-1);
            }}
          />
          {input}
          <IconButton
            icon={PlusIcon}
            label={t("settings.raise", { name: label })}
            variant="outline"
            repeat
            disabled={
              disabled || (shown !== null && shown === expose.value_max)
            }
            aria-disabled={saving || undefined}
            onClick={() => {
              if (!saving) onStep(1);
            }}
          />
        </div>
      )}
      {presets.length > 0 && (
        <Choices
          label={t("settings.presets", { name: label })}
          describedBy={describedBy}
          choices={presets.map((each) => ({
            id: each.name,
            label: choiceText(each.name, t),
          }))}
          selected={preset}
          disabled={disabled}
          onSelect={(name) => {
            const chosen = presets.find((each) => each.name === name);
            if (chosen !== undefined) onPreset(chosen.value);
          }}
        />
      )}
    </>
  );
}

const BARE_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);

export function NumberSlider({
  expose,
  label,
  labelId,
  value,
  disabled,
  saving,
  onSlide,
  onSlid,
}: {
  expose: Expose;
  label: string;
  labelId: string;
  value: number | null;
  disabled: boolean;
  saving: boolean;
  onSlide(value: number): void;
  onSlid(value: number): void;
}) {
  const t = useT();
  const root = useRef<HTMLSpanElement>(null);
  // Each set from the bare track asks once that its thumb take the focus: on the render
  // the set brings, when that render has a value. A set that brings none asks no more, so
  // a value typed later leaves the focus where it is.
  const [asked, setAsked] = useState(0);
  const answered = useRef(0);
  useEffect(() => {
    if (asked === answered.current) return;
    answered.current = asked;
    if (value === null) return;
    // Radix shows a new thumb once it has found its place, on a render of its own.
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLElement>('[role="slider"]')?.focus(),
    );
  }, [asked, value]);
  const min = expose.value_min ?? 0;
  const max = expose.value_max ?? 0;
  const setFromBare = (next: number) => {
    if (saving) return;
    setAsked((n) => n + 1);
    onSlide(next);
    onSlid(next);
  };
  const bare = value === null;
  const bareTrack = {
    role: "slider",
    tabIndex: disabled ? undefined : 0,
    "aria-labelledby": labelId,
    "aria-valuemin": min,
    "aria-valuemax": max,
    // A slider must have a value; its text says there is none.
    "aria-valuenow": min,
    "aria-valuetext": t("settings.notSet"),
    "aria-disabled": disabled || saving,
    onPointerDown: (event: PointerEvent<HTMLSpanElement>) => {
      // The slider has no thumb to move: the track sets the value itself.
      event.preventDefault();
      if (disabled) return;
      const box = event.currentTarget.getBoundingClientRect();
      const part = box.width > 0 ? (event.clientX - box.left) / box.width : 0;
      setFromBare(nearestStep(expose, min + part * (max - min)));
    },
    onKeyDown: (event: KeyboardEvent<HTMLSpanElement>) => {
      if (!BARE_KEYS.has(event.key)) return;
      event.preventDefault();
      if (!disabled) setFromBare(event.key === "End" ? max : min);
    },
  };
  return (
    <Slider
      ref={root}
      aria-label={label}
      min={min}
      max={max}
      step={stepOf(expose)}
      value={bare ? [] : [value]}
      disabled={disabled}
      className={cn("min-w-0 flex-1", bare && `rounded-full ${FOCUS_RING}`)}
      {...(bare ? bareTrack : {})}
      onValueChange={([next]) => {
        if (next !== undefined && !saving) onSlide(next);
      }}
      onValueCommit={([next]) => {
        if (next !== undefined && !saving) onSlid(next);
      }}
    />
  );
}
