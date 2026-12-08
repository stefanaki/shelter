import { MinusIcon, PlusIcon } from "@phosphor-icons/react";
import {
  cn,
  FOCUS_RING,
  IconButton,
  Inline,
  RangeSlider,
  Stack,
  Text,
  useLocale,
  type Entity,
} from "@shelter/sdk";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { zigbee, type Pending } from "./calls";
import {
  formatDegrees,
  formatTemperature,
  setpointOf,
  stepOf,
  stepped,
  snapped,
  type SetpointKind,
} from "./climates";
import { useT, type MessageKey } from "./i18n";
import type {
  ClimateState,
  SetpointRange,
  ZigbeeClimateSetArgs,
} from "./types.gen";

export const SEND_AFTER_MS = 800;

export type SetpointSize = "sm" | "md" | "lg";

const VALUE_CLASS: Record<SetpointSize, string> = {
  sm: "min-w-14 text-base",
  md: "min-w-16 text-xl",
  lg: "min-w-24 text-2xl",
};
const UNIT_CLASS: Record<SetpointSize, string> = {
  sm: "text-xs",
  md: "text-sm",
  lg: "text-base",
};
const BUTTON_SIZE = { sm: "sm", md: "sm", lg: "default" } as const;

export const SETPOINT_NAME: Record<SetpointKind, MessageKey> = {
  heating: "climate.heatTo",
  cooling: "climate.coolTo",
};

function argsFor(kind: SetpointKind, value: number): ZigbeeClimateSetArgs {
  return kind === "heating"
    ? { heating_setpoint: value }
    : { cooling_setpoint: value };
}

interface SetpointDraft {
  shown: number | null;
  step(by: 1 | -1): void;
  set(value: number): void;
}

function useSetpointDraft(
  entity: Entity,
  v: ClimateState,
  kind: SetpointKind,
  range: SetpointRange,
  run: Pending["run"],
): SetpointDraft {
  const [draft, setDraft] = useState<number | null>(null);
  const waiting = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const current = setpointOf(v, kind);
  const send = (value: number) => {
    const args = argsFor(kind, value);
    run(
      zigbee.call(entity.id, "zigbee.climate.set", args, {
        optimistic: { entityId: entity.id, patch: { ...args } },
      }),
    );
  };
  // A view that closes before the taps stop still sends the last of them.
  const sendWaiting = useRef<() => void>(() => undefined);
  sendWaiting.current = () => {
    const value = waiting.current;
    waiting.current = null;
    if (value !== null && value !== current) send(value);
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      sendWaiting.current();
    },
    [],
  );
  const step = (by: 1 | -1) => {
    const from = waiting.current ?? current;
    const next = stepped(from, by, range, v.local_temperature ?? null);
    if (next === from) return;
    waiting.current = next;
    setDraft(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setDraft(null);
      sendWaiting.current();
    }, SEND_AFTER_MS);
  };
  const set = (value: number) => {
    clearTimeout(timer.current);
    waiting.current = null;
    setDraft(null);
    send(snapped(value, range));
  };
  return { shown: draft ?? current, step, set };
}

export function Setpoint({
  entity,
  v,
  kind,
  range,
  run,
  size,
  label,
  lead,
  stepper = true,
  slider = false,
  disabled,
  active,
}: {
  entity: Entity;
  v: ClimateState;
  kind: SetpointKind;
  range: SetpointRange;
  run: Pending["run"];
  size: SetpointSize;
  label: string;
  lead?: ReactNode;
  stepper?: boolean;
  slider?: boolean;
  disabled: boolean;
  active: string | null;
}) {
  const t = useT();
  const locale = useLocale();
  const draft = useSetpointDraft(entity, v, kind, range, run);
  const { shown } = draft;
  const atMin = shown !== null && shown <= range.min;
  const atMax = shown !== null && shown >= range.max;
  const text = formatTemperature(shown, locale);
  // The slider names the setpoint where it shows; else the stepper says it above.
  const named = !slider;
  const onKey = (event: KeyboardEvent<HTMLOutputElement>) => {
    const keys: Record<string, () => void> = {
      ArrowUp: () => draft.step(1),
      ArrowRight: () => draft.step(1),
      ArrowDown: () => draft.step(-1),
      ArrowLeft: () => draft.step(-1),
      Home: () => draft.set(range.min),
      End: () => draft.set(range.max),
    };
    const press = keys[event.key];
    if (press === undefined || disabled) return;
    event.preventDefault();
    press();
  };
  const buttons = (
    <Inline gap={size === "lg" ? 2 : 1} className="shrink-0">
      <IconButton
        icon={MinusIcon}
        label={t("climate.lower")}
        variant="outline"
        size={BUTTON_SIZE[size]}
        className="rounded-full"
        repeat
        disabled={disabled || atMin}
        onClick={() => draft.step(-1)}
      />
      <output
        role="spinbutton"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuenow={shown ?? undefined}
        aria-valuemin={range.min}
        aria-valuemax={range.max}
        aria-valuetext={text}
        aria-disabled={disabled || undefined}
        onKeyDown={onKey}
        className={cn(
          "inline-flex items-baseline justify-center gap-0.5 rounded-md px-0.5 font-medium outline-none",
          FOCUS_RING,
          VALUE_CLASS[size],
          active,
        )}
      >
        <span className="font-mono tabular-nums">
          {formatDegrees(shown, locale)}
        </span>
        {shown !== null && (
          <span
            className={cn("font-sans text-muted-foreground", UNIT_CLASS[size])}
          >
            °C
          </span>
        )}
      </output>
      <IconButton
        icon={PlusIcon}
        label={t("climate.raise")}
        variant="outline"
        size={BUTTON_SIZE[size]}
        className="rounded-full"
        repeat
        disabled={disabled || atMax}
        onClick={() => draft.step(1)}
      />
    </Inline>
  );
  const namedStepper = (
    <Stack gap={1.5} className="shrink-0">
      {named && (
        <Text role="meta" truncate className="text-center">
          {label}
        </Text>
      )}
      {buttons}
    </Stack>
  );
  return (
    <Stack gap={size === "lg" ? 4 : 3} className="min-w-0">
      {stepper &&
        (lead === undefined ? (
          namedStepper
        ) : (
          <Inline justify="between" align="start" gap={2} wrap>
            {lead}
            {namedStepper}
          </Inline>
        ))}
      {slider && (
        <RangeSlider
          entity={entity}
          range={kind === "heating" ? "heating_range" : "cooling_range"}
          label={label}
          value={shown}
          step={stepOf(range)}
          format={(value) => formatTemperature(value, locale)}
          disabled={disabled}
          fill={kind === "heating" ? "heat" : "cool"}
          onCommit={draft.set}
        />
      )}
    </Stack>
  );
}
