import {
  type CardSize,
  type Entity,
  Grid,
  type Tone,
  Inline,
  Section,
  Stack,
  Text,
  cn,
  stateOf,
  useLocale,
} from "@shelter/sdk";
import type { ReactNode } from "react";
import { type Pending, isOffline, usePending, zigbee } from "./calls";
import {
  ACTIVITY_LOOK,
  type SetpointKind,
  activityOf,
  childLockOf,
  formatTemperature,
  leadingSetpoint,
  rangeOf,
  setpointsOf,
} from "./climates";
import {
  DeviceFacts,
  DeviceLine,
  DeviceMarks,
  type Presence,
  usePresence,
} from "./presence";
import { History } from "./History";
import { KIND_ICON } from "./kinds";
import { type MessageKey, type Translate, useT } from "./i18n";
import { SETPOINT_NAME, Setpoint, type SetpointSize } from "./Setpoint";
import type {
  ClimateState,
  DeviceState,
  ZigbeeClimateSetArgs,
} from "./types.gen";
import { GaugeIcon, LockSimpleIcon, WindIcon } from "@phosphor-icons/react";
import { ChoiceRow, Pill, Pills, StateLine, choiceName } from "./parts";
import { type Shown, Tile } from "./readout";

// From this width the stepper sits beside the state, named above its value.
const BESIDE_FROM_W = 3;
// From this height the mode and the marks have rows of their own, and the device's facts sit
// at the foot.
const ROWS_FROM_H = 3;
// From this height the setpoint has a slider, and the preset a row.
const SLIDER_FROM_H = 4;

export function ClimateCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  const t = useT();
  const presence = usePresence(entity);
  const pending = usePending();
  const v = stateOf<ClimateState>(entity);
  if (!v) return null;
  const beside = size.w >= BESIDE_FROM_W;
  const rows = size.h >= ROWS_FROM_H;
  const kind = leadingSetpoint(v);
  const headline = (
    <ClimateHeadline
      v={v}
      away={presence.away}
      pending={pending.pending}
      presence={rows ? null : presence}
    />
  );
  const setpoint = (lead?: ReactNode) =>
    kind === null ? (
      lead
    ) : (
      <ClimateSetpoint
        // A tap that waits is sent as the kind it was made for, when the lead changes.
        key={kind}
        entity={entity}
        v={v}
        kind={kind}
        pending={pending}
        size={beside ? "md" : "sm"}
        label={t(setpointName(v, kind))}
        lead={lead}
        slider={size.h >= SLIDER_FROM_H}
      />
    );
  return (
    <Stack gap={3} grow>
      {beside ? (
        setpoint(headline)
      ) : (
        <>
          {headline}
          {setpoint()}
        </>
      )}
      {rows && (
        <ModeChoices
          entity={entity}
          v={v}
          mode="system_mode"
          pending={pending}
        />
      )}
      {size.h >= SLIDER_FROM_H && (
        <ModeChoices entity={entity} v={v} mode="preset" pending={pending} />
      )}
      {rows && <ClimateMarks v={v} device={presence.device} />}
      {rows && <DeviceLine presence={presence} />}
    </Stack>
  );
}

export function ClimateDetail({ entity }: { entity: Entity }) {
  const t = useT();
  const presence = usePresence(entity);
  const pending = usePending();
  const v = stateOf<ClimateState>(entity);
  if (!v) return null;
  const kinds = setpointsOf(v);
  const first = leadingSetpoint(v);
  const headline = (
    <ClimateHeadline
      v={v}
      away={presence.away}
      pending={pending.pending}
      presence={null}
    />
  );
  return (
    <Stack gap={6}>
      <Stack gap={4}>
        {first === null ? (
          headline
        ) : (
          <ClimateSetpoint
            // A tap that waits is sent as the kind it was made for, when the lead changes.
            key={first}
            entity={entity}
            v={v}
            kind={first}
            pending={pending}
            size="lg"
            label={t(setpointName(v, first))}
            lead={headline}
            slider
          />
        )}
        {kinds
          .filter((kind) => kind !== first)
          .map((kind) => (
            <ClimateSetpoint
              key={kind}
              entity={entity}
              v={v}
              kind={kind}
              pending={pending}
              size="lg"
              label={t(setpointName(v, kind))}
              stepper={false}
              slider
            />
          ))}
      </Stack>
      <ClimateModes entity={entity} v={v} pending={pending} />
      <ClimateStatus v={v} presence={presence} />
      {v.measured.length > 0 && (
        <History
          entity={entity}
          op="zigbee.climate.history"
          fields={v.measured}
          fieldName={() => t("climate.room")}
        />
      )}
      <DeviceFacts presence={presence} />
    </Stack>
  );
}

export function climateIcon(entity: Entity) {
  const v = stateOf<ClimateState>(entity);
  const activity = v ? activityOf(v) : null;
  return activity === "heating" || activity === "cooling"
    ? ACTIVITY_LOOK[activity].icon
    : KIND_ICON["zigbee.climate"];
}

function setpointName(v: ClimateState, kind: SetpointKind): MessageKey {
  return setpointsOf(v).length > 1 ? SETPOINT_NAME[kind] : "climate.target";
}

function ClimateSetpoint({
  entity,
  v,
  kind,
  pending,
  size,
  label,
  lead,
  stepper,
  slider,
}: {
  entity: Entity;
  v: ClimateState;
  kind: SetpointKind;
  pending: Pending;
  size: SetpointSize;
  label: string;
  lead?: ReactNode;
  stepper?: boolean;
  slider?: boolean;
}) {
  const range = rangeOf(v, kind);
  if (range === null) return lead ?? null;
  const activity = activityOf(v);
  const active =
    (activity === "heating" && kind === "heating") ||
    (activity === "cooling" && kind === "cooling")
      ? ACTIVITY_LOOK[activity].colour
      : null;
  return (
    <Setpoint
      entity={entity}
      v={v}
      kind={kind}
      range={range}
      run={pending.run}
      size={size}
      label={label}
      lead={lead}
      stepper={stepper}
      slider={slider}
      disabled={isOffline(entity)}
      active={active}
    />
  );
}

function ClimateHeadline({
  v,
  away,
  pending,
  presence,
}: {
  v: ClimateState;
  away: string | null;
  pending: boolean;
  presence: Presence | null;
}) {
  const t = useT();
  const locale = useLocale();
  return (
    <Stack gap={1.5} className="min-w-0">
      <Text role="hero" truncate className="tabular-nums">
        <span className="sr-only">{t("climate.room")}: </span>
        {formatTemperature(v.local_temperature, locale)}
      </Text>
      <StateLine
        line={
          away === null ? (
            <ActivityLine v={v} />
          ) : (
            <Text role="meta" truncate>
              {away}
            </Text>
          )
        }
        pending={pending}
        marks={presence && <DeviceMarks presence={presence} />}
        marksAtEnd
      />
    </Stack>
  );
}

function ActivityLine({ v }: { v: ClimateState }) {
  const t = useT();
  const activity = activityOf(v);
  if (activity === null)
    return (
      <Text role="meta" truncate>
        {v.system_mode == null
          ? t("state.unknown")
          : choiceName("climateMode", v.system_mode, t)}
      </Text>
    );
  const { icon: Glyph, colour, word } = ACTIVITY_LOOK[activity];
  const working = activity === "heating" || activity === "cooling";
  return (
    <Inline gap={1} className="min-w-0">
      <Glyph
        aria-hidden
        weight={working ? "fill" : "regular"}
        className={cn("size-4 shrink-0", colour)}
      />
      <Text
        role="meta"
        truncate
        className={cn(working && `${colour} font-medium`)}
      >
        {t(word)}
      </Text>
    </Inline>
  );
}

function ClimateMarks({
  v,
  device,
}: {
  v: ClimateState;
  device: DeviceState | null;
}) {
  const t = useT();
  const childLock = childLockOf(device);
  const marks: ReactNode[] = [];
  if (v.valve_position != null)
    marks.push(
      <Pill key="valve" icon={GaugeIcon}>
        {t("climate.valve", { percent: v.valve_position })}
      </Pill>,
    );
  if (v.window_open === true)
    marks.push(
      <Pill key="window" icon={WindIcon} tone="info">
        {t("climate.windowOpen")}
      </Pill>,
    );
  if (childLock === true)
    marks.push(
      <Pill key="lock" icon={LockSimpleIcon}>
        {t("climate.childLock")}
      </Pill>,
    );
  return <Pills label={t("climate.marks")}>{marks}</Pills>;
}

type Mode = "system_mode" | "preset" | "fan_mode";

function modeArgs(mode: Mode, value: string): ZigbeeClimateSetArgs {
  switch (mode) {
    case "system_mode":
      return { system_mode: value };
    case "preset":
      return { preset: value };
    case "fan_mode":
      return { fan_mode: value };
  }
}

const MODE_LOOK: Record<Mode, { label: MessageKey; prefix: string }> = {
  system_mode: { label: "climate.mode", prefix: "climateMode" },
  preset: { label: "climate.preset", prefix: "preset" },
  fan_mode: { label: "climate.fanMode", prefix: "fanMode" },
};
// A mode of one choice is no choice: the headline says it. A preset of one is: on or not.
const FEWEST: Record<Mode, number> = { system_mode: 2, preset: 1, fan_mode: 1 };

function choicesOf(v: ClimateState, mode: Mode): string[] {
  switch (mode) {
    case "system_mode":
      return v.system_modes ?? [];
    case "preset":
      return v.presets ?? [];
    case "fan_mode":
      return v.fan_modes ?? [];
  }
}

function ModeChoices({
  entity,
  v,
  mode,
  pending,
}: {
  entity: Entity;
  v: ClimateState;
  mode: Mode;
  pending: Pending;
}) {
  const t = useT();
  const choices = choicesOf(v, mode);
  if (choices.length < FEWEST[mode]) return null;
  const { label, prefix } = MODE_LOOK[mode];
  const select = (value: string) => {
    const args = modeArgs(mode, value);
    pending.run(
      zigbee.call(entity.id, "zigbee.climate.set", args, {
        optimistic: { entityId: entity.id, patch: { ...args } },
      }),
    );
  };
  return (
    <ChoiceRow
      label={t(label)}
      prefix={prefix}
      values={choices}
      selected={v[mode] ?? null}
      disabled={isOffline(entity)}
      onSelect={select}
    />
  );
}

function ClimateModes({
  entity,
  v,
  pending,
}: {
  entity: Entity;
  v: ClimateState;
  pending: Pending;
}) {
  const t = useT();
  const modes: Mode[] = ["system_mode", "preset", "fan_mode"];
  const shown = modes.filter(
    (mode) => choicesOf(v, mode).length >= FEWEST[mode],
  );
  if (shown.length === 0) return null;
  return (
    <Section title={t("climate.modes")}>
      <Stack gap={4}>
        {shown.map((mode) => (
          <ModeChoices
            key={mode}
            entity={entity}
            v={v}
            mode={mode}
            pending={pending}
          />
        ))}
      </Stack>
    </Section>
  );
}

function statusOf(v: ClimateState, presence: Presence, t: Translate): Shown[] {
  const shown: Shown[] = [];
  if (v.valve_position != null)
    shown.push({
      icon: GaugeIcon,
      name: t("climate.valveName"),
      text: `${v.valve_position}%`,
      severity: null,
    });
  if (v.window_open != null)
    shown.push({
      icon: WindIcon,
      name: t("climate.window"),
      text: t(v.window_open ? "climate.open" : "climate.closed"),
      severity: null,
    });
  const childLock = childLockOf(presence.device);
  if (childLock !== null)
    shown.push({
      icon: LockSimpleIcon,
      name: t("climate.childLock"),
      text: t(childLock ? "state.on" : "state.off"),
      severity: null,
    });
  return shown;
}

function ClimateStatus({
  v,
  presence,
}: {
  v: ClimateState;
  presence: Presence;
}) {
  const t = useT();
  const shown = statusOf(v, presence, t);
  if (shown.length === 0) return null;
  return (
    <Section title={t("climate.marks")}>
      <div role="list" aria-label={t("climate.marks")}>
        <Grid columns={2} gap={2}>
          {shown.map((item) => (
            <Tile key={item.name} shown={item} />
          ))}
        </Grid>
      </div>
    </Section>
  );
}

// The theme's `heat` and `cool` on the dark scheme; the frame reads each again on both.
const ACTIVITY_TONE: Record<"heating" | "cooling", Tone> = {
  heating: { rgb: [255, 117, 64] },
  cooling: { rgb: [56, 189, 248] },
};

/** Warm while it heats, cold while it cools; idle, off or not known, none. */
export function climateTone(entity: Entity): Tone | null {
  const v = stateOf<ClimateState>(entity);
  if (!v || isOffline(entity)) return null;
  const activity = activityOf(v);
  return activity === "heating" || activity === "cooling"
    ? ACTIVITY_TONE[activity]
    : null;
}
