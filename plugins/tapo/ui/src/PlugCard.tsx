// A Tapo plug in two rows: its power, what it is doing and its switch; then, on a wide card,
// today's and this month's energy and the line's voltage and current, side by side.
import {
  formatNumber,
  Grid,
  Inline,
  Stack,
  Switch,
  Text,
  useLocale,
  type CardSize,
  type Entity,
} from "@shelter/sdk";
import { useT, type MessageKey } from "./i18n";
import { canSwitch, usePlug, type Plug } from "./plug";
import type { PlugState } from "./types.gen";

/** A card this wide has room for the readings beside one another. */
export function showsReadings(size: CardSize): boolean {
  return size.w >= 4;
}

export function PlugCard({ entity, size }: { entity: Entity; size: CardSize }) {
  const plug = usePlug(entity);
  if (!plug) return null;
  return (
    <Stack gap={3}>
      <PlugHeader plug={plug} />
      {showsReadings(size) && <Readings v={plug.v} />}
    </Stack>
  );
}

/** The power now, what the plug is doing, and its switch. */
export function PlugHeader({ plug }: { plug: Plug }) {
  const t = useT();
  const locale = useLocale();
  const { v } = plug;
  const status = [
    v.on ? t("plug.on") : t("plug.off"),
    ...(v.kept_on ? [t("plug.keptOn")] : []),
    ...(v.overloaded ? [t("plug.overloaded")] : []),
  ].join(" · ");
  return (
    <Inline justify="between" gap={3}>
      <Stack gap={1}>
        <Text role="hero">{formatNumber(v.power, locale, "W")}</Text>
        <Text role="meta" truncate>
          {status}
        </Text>
      </Stack>
      <Switch
        checked={v.on}
        disabled={plug.locked || !canSwitch(v)}
        aria-label={t("plug.power")}
        onCheckedChange={plug.toggle}
      />
    </Inline>
  );
}

function Readings({ v }: { v: PlugState }) {
  const t = useT();
  const locale = useLocale();
  const readings: [MessageKey, number | null | undefined, string][] = [
    ["plug.today", v.energy_today, "kWh"],
    ["plug.month", v.energy_month, "kWh"],
    ["plug.voltage", v.voltage, "V"],
    ["plug.current", v.current, "A"],
  ];
  return (
    <Grid columns={4} gap={2}>
      {readings.map(([label, value, unit]) => (
        <Stack key={label} gap={0}>
          <Text role="meta" truncate>
            {t(label)}
          </Text>
          <Text role="body" truncate>
            {formatNumber(value, locale, unit)}
          </Text>
        </Stack>
      ))}
    </Grid>
  );
}
