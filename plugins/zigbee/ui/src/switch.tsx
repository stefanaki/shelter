import {
  formatNumber,
  Grid,
  Inline,
  List,
  ListRow,
  Section,
  Stack,
  stateOf,
  Switch,
  powerTone,
  useEntities,
  useLocale,
  type CardSize,
  type Entity,
  type Tone,
} from "@shelter/sdk";
import { useCallback, type ReactNode } from "react";
import { isOffline, usePending, zigbee, type Pending } from "./calls";
import { History } from "./History";
import { useT, type MessageKey } from "./i18n";
import { FIELDS as SENSOR_FIELDS } from "./fields";
import { PowerRow, Sending, useOnText } from "./parts";
import {
  DeviceFacts,
  DeviceMarks,
  usePresence,
  type Presence,
} from "./presence";
import { Reading, Tile, type Shown } from "./readout";
import type { SwitchState } from "./types.gen";

type MeterField = "power" | "energy" | "voltage" | "current";
const UNITS: Record<MeterField, string> = {
  power: "W",
  energy: "kWh",
  voltage: "V",
  current: "A",
};
const NAMES: Record<MeterField, MessageKey> = {
  power: "switch.power",
  energy: "switch.energy",
  voltage: "switch.voltage",
  current: "switch.current",
};
const FIELDS: readonly MeterField[] = ["power", "energy", "voltage", "current"];
// Below this width the readings do not fit beside one another.
const READINGS_FROM_W = 4;

function readingsOf(v: SwitchState): MeterField[] {
  return FIELDS.filter((f) => v[f] != null || v.measured.includes(f));
}

function isMeterField(field: string): field is MeterField {
  return Object.hasOwn(UNITS, field);
}

export function SwitchCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  const presence = usePresence(entity);
  const pending = usePending();
  const v = stateOf<SwitchState>(entity);
  if (!v) return null;
  const rest = readingsOf(v).filter((f) => f !== "power");
  return (
    <Stack gap={3}>
      <SwitchRow
        entity={entity}
        v={v}
        pending={pending}
        presence={presence}
        marks={<DeviceMarks presence={presence} />}
      />
      {size.w >= READINGS_FROM_W && rest.length > 0 && (
        <Readings v={v} fields={rest} />
      )}
    </Stack>
  );
}

export function SwitchDetail({ entity }: { entity: Entity }) {
  const t = useT();
  const presence = usePresence(entity);
  const pending = usePending();
  const v = stateOf<SwitchState>(entity);
  if (!v) return null;
  // The power is the headline already.
  const rest = readingsOf(v).filter((f) => f !== "power");
  return (
    <Stack gap={6}>
      <SwitchRow
        entity={entity}
        v={v}
        pending={pending}
        presence={presence}
        marks={null}
      />
      {rest.length > 0 && <Tiles v={v} fields={rest} />}
      {v.measured.length > 0 && (
        <History
          entity={entity}
          op="zigbee.switch.history"
          fields={v.measured}
          fieldName={(f) => (isMeterField(f) ? t(NAMES[f]) : f)}
        />
      )}
      <OtherSwitches entity={entity} />
      <DeviceFacts presence={presence} />
    </Stack>
  );
}

function SwitchRow({
  entity,
  v,
  pending,
  presence,
  marks,
}: {
  entity: Entity;
  v: SwitchState;
  pending: Pending;
  presence: Presence;
  marks: ReactNode;
}) {
  const locale = useLocale();
  const onText = useOnText();
  const metered = readingsOf(v).includes("power");
  return (
    <PowerRow
      hero
      value={
        metered ? formatNumber(v.power, locale, UNITS.power) : onText(v.on)
      }
      meta={presence.away ?? (metered ? onText(v.on) : undefined)}
      marks={marks}
      on={v.on}
      pending={pending.pending}
      disabled={isOffline(entity)}
      onChange={(on) => pending.run(setSwitch(entity, on))}
    />
  );
}

function setSwitch(entity: Entity, on: boolean): Promise<unknown> {
  return zigbee.call(
    entity.id,
    "zigbee.switch.set",
    { on },
    { optimistic: { entityId: entity.id, patch: { on } } },
  );
}

function useShown(): (v: SwitchState, field: MeterField) => Shown {
  const t = useT();
  const locale = useLocale();
  return (v, field) => ({
    icon: SENSOR_FIELDS[field].icon,
    name: t(NAMES[field]),
    text: formatNumber(v[field], locale, UNITS[field]),
    severity: null,
  });
}

function Readings({ v, fields }: { v: SwitchState; fields: MeterField[] }) {
  const shown = useShown();
  return (
    <Grid columns={3} gap={2}>
      {fields.map((field) => (
        <Reading key={field} shown={shown(v, field)} />
      ))}
    </Grid>
  );
}

function Tiles({ v, fields }: { v: SwitchState; fields: MeterField[] }) {
  const t = useT();
  const shown = useShown();
  return (
    <div role="list" aria-label={t("sensor.readings")}>
      <Grid columns={2} gap={2}>
        {fields.map((field) => (
          <Tile key={field} shown={shown(v, field)} />
        ))}
      </Grid>
    </div>
  );
}

function deviceSwitches(entity: Entity): string {
  const local = entity.id.slice(entity.connection.length + 1);
  const at = local.indexOf("-switch");
  return at < 0 ? local : local.slice(0, at + "-switch".length);
}

function OtherSwitches({ entity }: { entity: Entity }) {
  const t = useT();
  const prefix = `${entity.connection}.${deviceSwitches(entity)}-`;
  const isOther = useCallback(
    (e: Entity) =>
      e.id !== entity.id &&
      e.id.startsWith(prefix) &&
      e.types.includes("zigbee.switch"),
    [entity.id, prefix],
  );
  const others = useEntities(isOther);
  if (others.length === 0) return null;
  return (
    <Section title={t("switch.others")}>
      <List label={t("switch.others")}>
        {others.map((other) => (
          <OtherSwitch key={other.id} entity={other} />
        ))}
      </List>
    </Section>
  );
}

function OtherSwitch({ entity }: { entity: Entity }) {
  const onText = useOnText();
  const pending = usePending();
  const v = stateOf<SwitchState>(entity);
  return (
    <ListRow
      title={entity.name}
      meta={
        <Inline gap={1.5}>
          {onText(v?.on)}
          {pending.pending && <Sending />}
        </Inline>
      }
      actions={
        <Switch
          checked={v?.on === true}
          disabled={!v || isOffline(entity)}
          aria-label={entity.name}
          onCheckedChange={(on) => pending.run(setSwitch(entity, on))}
        />
      }
    />
  );
}

/** Warm while it is on, by what it draws when it measures that; off or not known, none. */
export function switchTone(entity: Entity): Tone | null {
  const v = stateOf<SwitchState>(entity);
  if (v?.on !== true || isOffline(entity)) return null;
  return powerTone(v.power);
}
