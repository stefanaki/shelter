// A Tapo plug: its power now and its switch, then today's and this month's energy, then the
// line's voltage and current as the card grows.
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
import { useT } from "./i18n";
import { canSwitch, usePlug, type Plug } from "./plug";
import type { PlugState } from "./types.gen";

type Part = "energy" | "line";

/** What a card of `size` has room for, below the power and the switch. */
export function partsFor(size: CardSize): ReadonlySet<Part> {
  if (size.h >= 4) return new Set(["energy", "line"]);
  if (size.h >= 3 || size.w >= 4) return new Set(["energy"]);
  return new Set();
}

export function PlugCard({ entity, size }: { entity: Entity; size: CardSize }) {
  const plug = usePlug(entity);
  if (!plug) return null;
  const parts = partsFor(size);
  return (
    <Stack gap={3}>
      <PlugHeader plug={plug} />
      {parts.has("energy") && <Energy v={plug.v} />}
      {parts.has("line") && <Line v={plug.v} />}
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

function Energy({ v }: { v: PlugState }) {
  const t = useT();
  const locale = useLocale();
  return (
    <Grid columns={2} gap={2}>
      <Reading
        label={t("plug.today")}
        value={formatNumber(v.energy_today, locale, "kWh")}
      />
      <Reading
        label={t("plug.month")}
        value={formatNumber(v.energy_month, locale, "kWh")}
      />
    </Grid>
  );
}

function Line({ v }: { v: PlugState }) {
  const t = useT();
  const locale = useLocale();
  return (
    <Grid columns={2} gap={2}>
      <Reading
        label={t("plug.voltage")}
        value={formatNumber(v.voltage, locale, "V")}
      />
      <Reading
        label={t("plug.current")}
        value={formatNumber(v.current, locale, "A")}
      />
    </Grid>
  );
}

function Reading({ label, value }: { label: string; value: string }) {
  return (
    <Stack gap={0}>
      <Text role="meta" truncate>
        {label}
      </Text>
      <Text role="value" truncate>
        {value}
      </Text>
    </Stack>
  );
}
