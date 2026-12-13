import { DropIcon, DropSlashIcon } from "@phosphor-icons/react";
import {
  Button,
  type CardSize,
  ConfirmDialog,
  type Entity,
  Grid,
  IconButton,
  type IconType,
  Inline,
  RangeSlider,
  Section,
  Stack,
  Text,
  type Tone,
  cn,
  signalTone,
  stateOf,
  useEntity,
  useLocale,
} from "@shelter/sdk";
import { type ReactNode, useState } from "react";
import {
  DeviceFacts,
  DeviceLine,
  DeviceMarks,
  type Presence,
  deviceIdOf,
  usePresence,
} from "./presence";
import { KIND_ICON } from "./kinds";
import { type Translate, useT } from "./i18n";
import { Pill, Pills, StateLine } from "./parts";
import { type Shown, Tile, show } from "./readout";
import type { SensorState, ValveState, ZigbeeValveSetArgs } from "./types.gen";
import { FIELDS, type FieldId } from "./fields";
import { fieldsOf, isDetected } from "./readings";
import { isOffline, usePending, zigbee } from "./calls";

// From this width the valve's glyph sits before its state and the button beside them.
const BESIDE_FROM_W = 3;
// From this width the button names what it does, and the position slider has room.
const LABEL_FROM_W = 4;
// From this height the water has a row of marks, the slider shows on any width, and the
// device's facts sit at the foot.
const ROWS_FROM_H = 3;

export function ValveCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  const t = useT();
  const presence = usePresence(entity);
  const water = useWater(entity);
  const v = stateOf<ValveState>(entity);
  const control = useValveControl(entity, v, water);
  if (!v) return null;
  const beside = size.w >= BESIDE_FROM_W;
  const rows = size.h >= ROWS_FROM_H;
  const slider = v.features.position && (rows || size.w >= LABEL_FROM_W);
  // A tall card has a row for the water; a short one names the most urgent in its line. The
  // slider says the position where it shows.
  const alert = rows ? null : alertLine(v, water, t);
  const line = presence.away
    ? { text: presence.away, tone: null }
    : (alert ?? (slider ? QUIET : positionLine(v, t)));
  const button = (
    <ValveButton control={control} v={v} labelled={size.w >= LABEL_FROM_W} />
  );
  return (
    <Stack gap={3} grow>
      <Inline justify="between" align="start" gap={2}>
        <ValveHeadline
          v={v}
          glyph={beside}
          line={line}
          pending={control.pending}
          presence={rows ? null : presence}
        />
        {beside && button}
      </Inline>
      {!beside && button}
      {slider && <PositionSlider entity={entity} v={v} control={control} />}
      {rows && <WaterMarks v={v} water={water} />}
      {rows && <DeviceLine presence={presence} />}
      {control.dialog}
    </Stack>
  );
}

export function ValveDetail({ entity }: { entity: Entity }) {
  const t = useT();
  const presence = usePresence(entity);
  const water = useWater(entity);
  const v = stateOf<ValveState>(entity);
  const control = useValveControl(entity, v, water);
  if (!v) return null;
  const line = presence.away
    ? { text: presence.away, tone: null }
    : (alertLine(v, water, t) ?? QUIET);
  const supply = supplyOf(v, t);
  const tiles = [
    ...(supply === null ? [] : [supply]),
    ...water.detections,
    ...water.flows,
  ];
  return (
    <Stack gap={6}>
      <Stack gap={4}>
        <ValveHeadline
          v={v}
          glyph
          line={line}
          pending={control.pending}
          presence={null}
        />
        <Inline gap={2} wrap>
          <Button
            // While a leak is reported, opening is no step to lead with.
            variant={v.open === true || control.asks ? "outline" : "default"}
            disabled={control.disabled}
            onClick={control.open}
          >
            <DropIcon aria-hidden />
            {t("cover.open")}
          </Button>
          <Button
            variant={v.open === true ? "default" : "outline"}
            disabled={control.disabled}
            onClick={control.close}
          >
            <DropSlashIcon aria-hidden />
            {t("cover.close")}
          </Button>
        </Inline>
        {v.features.position && (
          <PositionSlider entity={entity} v={v} control={control} />
        )}
      </Stack>
      {tiles.length > 0 && (
        <Section title={t("valve.water")}>
          <div role="list" aria-label={t("valve.water")}>
            <Grid columns={2} gap={2}>
              {tiles.map((shown) => (
                <Tile key={shown.name} shown={shown} />
              ))}
            </Grid>
          </div>
        </Section>
      )}
      <DeviceFacts presence={presence} />
      {control.dialog}
    </Stack>
  );
}

export function valveIcon(entity: Entity): IconType {
  const open = stateOf<ValveState>(entity)?.open;
  if (open == null) return KIND_ICON["zigbee.valve"];
  return open ? DropIcon : DropSlashIcon;
}

const QUIET: ValveLine = { text: "", tone: null };

function alertLine(
  v: ValveState,
  water: Water,
  t: Translate,
): ValveLine | null {
  if (water.leak) return { text: t("valve.leak"), tone: "destructive" };
  if (v.dry === true) return { text: t("valve.supplyNone"), tone: "warning" };
  return null;
}

function positionLine(v: ValveState, t: Translate): ValveLine {
  const at = v.features.position && v.open === true ? v.position : null;
  return {
    text: at == null ? "" : t("valve.at", { percent: at }),
    tone: null,
  };
}

function WaterMarks({ v, water }: { v: ValveState; water: Water }) {
  const t = useT();
  const marks: ReactNode[] = [];
  if (water.leak)
    marks.push(
      <Pill key="leak" icon={DropIcon} tone="destructive">
        {t("valve.leak")}
      </Pill>,
    );
  if (v.dry === true)
    marks.push(
      <Pill key="dry" icon={DropSlashIcon} tone="warning">
        {t("valve.supplyNone")}
      </Pill>,
    );
  for (const flow of water.flows)
    marks.push(
      <Pill key={flow.name} icon={flow.icon}>
        {flow.name} {flow.text}
      </Pill>,
    );
  return <Pills label={t("valve.water")}>{marks}</Pills>;
}

// A leak before the flow, as the sensor lists them.
const WATER_FIELDS: readonly FieldId[] = [
  "water_leak",
  "water",
  "flow",
  "volume_flow_rate",
];

function sensorIdOf(entity: Entity): string {
  return `${deviceIdOf(entity)}-sensor`;
}

export interface Water {
  leak: boolean;
  detections: Shown[];
  flows: Shown[];
}

function useWater(entity: Entity): Water {
  const t = useT();
  const locale = useLocale();
  const sensor = stateOf<SensorState>(useEntity(sensorIdOf(entity)));
  const water: Water = { leak: false, detections: [], flows: [] };
  if (!sensor) return water;
  for (const id of fieldsOf(sensor).filter((id) => WATER_FIELDS.includes(id))) {
    const field = FIELDS[id];
    if (field.kind === "detection") {
      water.detections.push(show(id, sensor, t, locale));
      if (isDetected(field, sensor[id]) === true) water.leak = true;
    } else water.flows.push(show(id, sensor, t, locale));
  }
  return water;
}

function supplyOf(v: ValveState, t: Translate): Shown | null {
  if (!v.features.dry) return null;
  return {
    icon: v.dry === true ? DropSlashIcon : DropIcon,
    name: t("valve.supply"),
    text:
      v.dry == null
        ? "—"
        : t(v.dry ? "valve.supplyNone" : "valve.supplyNormal"),
    severity: v.dry === true ? "warning" : null,
  };
}

interface ValveLine {
  text: string;
  tone: "destructive" | "warning" | null;
}

const LINE_CLASS = {
  destructive: "font-medium text-destructive",
  warning: "font-medium text-warning",
} as const;

function ValveHeadline({
  v,
  glyph,
  line,
  pending,
  presence,
}: {
  v: ValveState;
  glyph: boolean;
  line: ValveLine;
  pending: boolean;
  presence: Presence | null;
}) {
  const t = useT();
  return (
    <Stack gap={1.5} className="min-w-0">
      {v.open == null ? (
        <Text role="value" className="text-muted-foreground">
          {t("state.unknown")}
        </Text>
      ) : (
        <Inline gap={2} className="min-w-0">
          {glyph && <ValveGlyph open={v.open} />}
          <Text role="hero" truncate>
            {t(v.open ? "valve.opened" : "valve.closed")}
          </Text>
        </Inline>
      )}
      <StateLine
        line={
          line.text !== "" ? (
            <Text
              role="meta"
              truncate
              className={cn("tabular-nums", line.tone && LINE_CLASS[line.tone])}
            >
              {line.text}
            </Text>
          ) : null
        }
        pending={pending}
        marks={presence && <DeviceMarks presence={presence} />}
        marksAtEnd
      />
    </Stack>
  );
}

function ValveGlyph({ open }: { open: boolean }) {
  const Glyph = open ? DropIcon : DropSlashIcon;
  return (
    <Glyph
      aria-hidden
      weight={open ? "fill" : "regular"}
      className={cn(
        "size-7 shrink-0",
        open ? "text-on" : "text-muted-foreground",
      )}
    />
  );
}

interface ValveControl {
  pending: boolean;
  disabled: boolean;
  asks: boolean;
  open(): void;
  close(): void;
  setPosition(position: number): void;
  dialog: ReactNode;
}

function patchFor(args: ZigbeeValveSetArgs): Partial<ValveState> {
  return args.position == null
    ? { ...args }
    : { ...args, open: args.position > 0 };
}

function useValveControl(
  entity: Entity,
  v: ValveState | null,
  water: Water,
): ValveControl {
  const t = useT();
  const { pending, run } = usePending();
  const [asking, setAsking] = useState(false);
  // The last change asked for stays while the dialog closes, so the dialog never lacks one.
  const [change, setChange] = useState<ZigbeeValveSetArgs | null>(null);
  const send = (args: ZigbeeValveSetArgs) =>
    run(
      zigbee.call(entity.id, "zigbee.valve.set", args, {
        optimistic: { entityId: entity.id, patch: patchFor(args) },
      }),
    );
  const opening = (args: ZigbeeValveSetArgs) =>
    args.open === true || (args.position != null && args.position > 0);
  const set = (args: ZigbeeValveSetArgs) => {
    if (water.leak && v?.open !== true && opening(args)) {
      setChange(args);
      setAsking(true);
    } else send(args);
  };
  const dialog = change !== null && (
    <ConfirmDialog
      open={asking}
      onOpenChange={setAsking}
      title={t("valve.confirmTitle", { name: entity.name })}
      description={t("valve.confirmText")}
      operations={zigbee}
      target={entity.id}
      op="zigbee.valve.set"
      args={change}
      optimistic={{ entityId: entity.id, patch: patchFor(change) }}
      confirmText={t("cover.open")}
    />
  );
  return {
    pending,
    disabled: isOffline(entity),
    asks: water.leak,
    open: () => set({ open: true }),
    close: () => set({ open: false }),
    setPosition: (position) => set({ position }),
    dialog,
  };
}

function PositionSlider({
  entity,
  v,
  control,
}: {
  entity: Entity;
  v: ValveState;
  control: ValveControl;
}) {
  const t = useT();
  return (
    <RangeSlider
      entity={entity}
      label={t("cover.position")}
      value={v.position ?? null}
      format={(percent) => `${percent}%`}
      disabled={control.disabled}
      onCommit={control.setPosition}
    />
  );
}

function ValveButton({
  control,
  v,
  labelled,
}: {
  control: ValveControl;
  v: ValveState;
  labelled: boolean;
}) {
  const t = useT();
  const closing = v.open === true;
  const icon = closing ? DropSlashIcon : DropIcon;
  const label = t(closing ? "cover.close" : "cover.open");
  const onClick = closing ? control.close : control.open;
  if (!labelled)
    return (
      <IconButton
        icon={icon}
        label={label}
        variant="outline"
        disabled={control.disabled}
        onClick={onClick}
      />
    );
  const Glyph = icon;
  return (
    <Button
      variant="outline"
      size="sm"
      className="shrink-0"
      disabled={control.disabled}
      onClick={onClick}
    >
      <Glyph aria-hidden />
      {label}
    </Button>
  );
}

// No supply wants a look, not help: as faint as a sensor's warning.
const DRY_LEVEL = 0.6;

/** A warning while its supply is dry. A leak is its sensor's alarm, on that card. */
export function valveTone(entity: Entity): Tone | null {
  const v = stateOf<ValveState>(entity);
  if (!v || isOffline(entity)) return null;
  return v.dry === true ? signalTone("warning", DRY_LEVEL) : null;
}
