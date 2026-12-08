import { FanIcon } from "@phosphor-icons/react";
import {
  type CardSize,
  type Entity,
  Inline,
  RangeSlider,
  Stack,
  Switch,
  Text,
  cn,
  stateOf,
} from "@shelter/sdk";
import { type Pending, isOffline, usePending, zigbee } from "./calls";
import {
  DeviceFacts,
  DeviceLine,
  DeviceMarks,
  type Presence,
  usePresence,
} from "./presence";
import { type Translate, useT } from "./i18n";
import { ChoiceRow, StateLine, choiceName } from "./parts";
import type { FanState, ZigbeeFanSetArgs } from "./types.gen";

// From this width the fan's glyph sits before its state, and the modes or the speed have room
// under it.
const GLYPH_FROM_W = 3;
const CONTROL_FROM_W = 4;
// From this height the modes or the speed show on any width, and the device's facts sit at
// the foot.
const ROWS_FROM_H = 3;

export function FanCard({ entity, size }: { entity: Entity; size: CardSize }) {
  const presence = usePresence(entity);
  const pending = usePending();
  const v = stateOf<FanState>(entity);
  if (!v) return null;
  const rows = size.h >= ROWS_FROM_H;
  return (
    <Stack gap={3} grow>
      <FanRow
        entity={entity}
        v={v}
        glyph={size.w >= GLYPH_FROM_W}
        pending={pending.pending}
        presence={presence}
        marks={!rows}
        onPower={(on) => power(entity, on, pending)}
      />
      {(rows || size.w >= CONTROL_FROM_W) && (
        <FanControl entity={entity} v={v} pending={pending} />
      )}
      {rows && <DeviceLine presence={presence} />}
    </Stack>
  );
}

export function FanDetail({ entity }: { entity: Entity }) {
  const presence = usePresence(entity);
  const pending = usePending();
  const v = stateOf<FanState>(entity);
  if (!v) return null;
  return (
    <Stack gap={6}>
      <Stack gap={4}>
        <FanRow
          entity={entity}
          v={v}
          glyph
          pending={pending.pending}
          presence={presence}
          marks={false}
          onPower={(on) => power(entity, on, pending)}
        />
        <FanControl entity={entity} v={v} pending={pending} />
      </Stack>
      <DeviceFacts presence={presence} />
    </Stack>
  );
}

function power(entity: Entity, on: boolean, pending: Pending) {
  pending.run(
    zigbee.call(
      entity.id,
      "zigbee.fan.set",
      { on },
      { optimistic: { entityId: entity.id, patch: { on } } },
    ),
  );
}

function FanRow({
  entity,
  v,
  glyph,
  pending,
  presence,
  marks,
  onPower,
}: {
  entity: Entity;
  v: FanState;
  glyph: boolean;
  pending: boolean;
  presence: Presence;
  marks: boolean;
  onPower(on: boolean): void;
}) {
  const t = useT();
  const running = v.on === true;
  const blow = running ? blowText(v, t) : null;
  const line = presence.away ?? (running ? t("fan.running") : "");
  return (
    <Inline justify="between" align="start" gap={3}>
      <Stack gap={1.5} className="min-w-0">
        <Inline gap={2} className="min-w-0">
          {glyph && <FanGlyph running={running} size="lg" />}
          {v.on == null ? (
            <Text role="value" truncate className="text-muted-foreground">
              {t("state.unknown")}
            </Text>
          ) : (
            // A narrow card's switch leaves a mode's name too little room for the hero.
            <Text role={glyph ? "hero" : "value"} truncate>
              {blow ?? t(running ? "state.on" : "state.off")}
            </Text>
          )}
        </Inline>
        <StateLine
          line={
            line !== "" ? (
              <>
                {!glyph && running && <FanGlyph running size="sm" />}
                <Text role="meta" truncate>
                  {line}
                </Text>
              </>
            ) : null
          }
          pending={pending}
          marks={marks && <DeviceMarks presence={presence} />}
          marksAtEnd
        />
      </Stack>
      <Switch
        checked={running}
        disabled={isOffline(entity)}
        aria-label={t("state.power")}
        onCheckedChange={onPower}
      />
    </Inline>
  );
}

function FanGlyph({ running, size }: { running: boolean; size: "sm" | "lg" }) {
  return (
    <FanIcon
      aria-hidden
      weight={running ? "fill" : "regular"}
      className={cn(
        "shrink-0",
        size === "lg" ? "size-7" : "size-4",
        running
          ? "text-on motion-safe:animate-spin motion-safe:[animation-duration:2.4s]"
          : "text-muted-foreground",
      )}
    />
  );
}

function FanControl({
  entity,
  v,
  pending,
}: {
  entity: Entity;
  v: FanState;
  pending: Pending;
}) {
  const t = useT();
  const disabled = isOffline(entity);
  const modes = modesOf(v);
  const send = (args: ZigbeeFanSetArgs) =>
    pending.run(
      zigbee.call(entity.id, "zigbee.fan.set", args, {
        optimistic: { entityId: entity.id, patch: { ...args } },
      }),
    );
  if (hasSpeed(v))
    return (
      <RangeSlider
        entity={entity}
        range="speed_range"
        label={t("fan.speed")}
        value={v.speed ?? null}
        step={1}
        format={(speed) => speedText(v, speed, t)}
        disabled={disabled}
        onCommit={(speed) => send(speedArgs(speed))}
      />
    );
  if (modes.length === 0) return null;
  return (
    <ChoiceRow
      label={t("climate.mode")}
      prefix="fanMode"
      values={modes}
      // Off, it shows no mode as the one it runs in.
      selected={v.on === true ? (v.mode ?? null) : null}
      disabled={disabled}
      onSelect={(mode) => send(modeArgs(mode))}
    />
  );
}

// Zigbee's fan modes `off` and `on` are what the fan's switch does.
const SWITCH_MODES = new Set(["off", "on"]);
// Up to this many speeds a speed reads as a step ("Speed 2 of 4"); more read as a percent.
const MOST_STEPS = 10;

function modesOf(v: FanState): string[] {
  return (v.modes ?? []).filter((mode) => !SWITCH_MODES.has(mode));
}

function hasSpeed(v: FanState): boolean {
  return v.speed_range != null;
}

function speedText(v: FanState, speed: number, t: Translate): string {
  const range = v.speed_range;
  if (range == null) return String(speed);
  if (range.max - range.min + 1 <= MOST_STEPS)
    return t("fan.speedOf", { speed, max: range.max });
  const percent = Math.round((speed / range.max) * 100);
  return `${speed > 0 ? Math.max(1, percent) : 0}%`;
}

function blowText(v: FanState, t: Translate): string | null {
  if (v.mode != null && !SWITCH_MODES.has(v.mode))
    return choiceName("fanMode", v.mode, t);
  if (v.speed != null && hasSpeed(v)) return speedText(v, v.speed, t);
  return null;
}

export function modeArgs(mode: string): ZigbeeFanSetArgs {
  return { on: true, mode };
}

function speedArgs(speed: number): ZigbeeFanSetArgs {
  return { on: speed > 0, speed };
}
