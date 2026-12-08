import {
  Grid,
  signalTone,
  Stack,
  stateOf,
  Text,
  useLocale,
  type CardSize,
  type Entity,
  type IconType,
  type Tone,
} from "@shelter/sdk";
import { isOffline } from "./calls";
import { DeviceFacts, DeviceLine, FACTS_FROM_H, usePresence } from "./presence";
import { FIELDS, isFieldId } from "./fields";
import { History } from "./History";
import { KIND_ICON } from "./kinds";
import { useT } from "./i18n";
import { Headline, Reading, show, Tile } from "./readout";
import { headlineOf, isDetected, othersOf, severityOn } from "./readings";
import type { SensorState } from "./types.gen";

// Below this width the readings do not fit beside one another; the line under the headline
// names the first two instead.
const READINGS_FROM_W = 4;
const PER_ROW = 3;
const SUMMARY_FIELDS = 2;
// A warning wants a look, not help: its wash is fainter than an alarm's.
const WARNING_LEVEL = 0.6;

export function SensorCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  const t = useT();
  const locale = useLocale();
  const presence = usePresence(entity);
  const v = stateOf<SensorState>(entity);
  if (!v) return null;
  const headline = headlineOf(v);
  if (headline === null)
    return (
      <Stack gap={1}>
        <Text role="muted">{t("sensor.none")}</Text>
        {presence.away && <Text role="meta">{presence.away}</Text>}
      </Stack>
    );
  const others = othersOf(v, headline);
  const wide = size.w >= READINGS_FROM_W;
  const tall = size.h >= FACTS_FROM_H;
  const summary = others
    .slice(0, SUMMARY_FIELDS)
    .map((id) => show(id, v, t, locale).text)
    .join(" · ");
  return (
    <Stack gap={3} grow>
      <Headline
        shown={show(headline, v, t, locale)}
        line={presence.away ?? (wide || summary === "" ? null : summary)}
        presence={tall ? null : presence}
      />
      {wide && others.length > 0 && (
        <Grid columns={PER_ROW} gap={2}>
          {others.slice(0, (size.h - 1) * PER_ROW).map((id) => (
            <Reading key={id} shown={show(id, v, t, locale)} />
          ))}
        </Grid>
      )}
      {tall && <DeviceLine presence={presence} />}
    </Stack>
  );
}

export function SensorDetail({ entity }: { entity: Entity }) {
  const t = useT();
  const locale = useLocale();
  const presence = usePresence(entity);
  const v = stateOf<SensorState>(entity);
  if (!v) return null;
  const headline = headlineOf(v);
  const others = othersOf(v, headline);
  return (
    <Stack gap={6}>
      {headline === null ? (
        <Text role="muted">{t("sensor.none")}</Text>
      ) : (
        <Headline
          shown={show(headline, v, t, locale)}
          line={presence.away}
          presence={null}
        />
      )}
      {others.length > 0 && (
        <div role="list" aria-label={t("sensor.readings")}>
          <Grid columns={2} gap={2}>
            {others.map((id) => (
              <Tile key={id} shown={show(id, v, t, locale)} />
            ))}
          </Grid>
        </div>
      )}
      {v.measured.length > 0 && (
        <History
          entity={entity}
          op="zigbee.sensor.history"
          fields={v.measured}
          fieldName={(f) => (isFieldId(f) ? t(FIELDS[f].name) : f)}
        />
      )}
      <DeviceFacts presence={presence} />
    </Stack>
  );
}

export function sensorTone(entity: Entity): Tone | null {
  const v = stateOf<SensorState>(entity);
  if (!v || isOffline(entity)) return null;
  switch (severityOn(v)) {
    case "alarm":
      return signalTone("alarm");
    case "warning":
      return signalTone("warning", WARNING_LEVEL);
    default:
      return null;
  }
}

export function sensorIcon(entity: Entity): IconType {
  const v = stateOf<SensorState>(entity);
  const headline = v ? headlineOf(v) : null;
  if (!v || headline === null) return KIND_ICON["zigbee.sensor"];
  const field = FIELDS[headline];
  if (field.kind === "detection" && isDetected(field, v[headline]))
    return field.iconDetected ?? field.icon;
  return field.icon;
}
