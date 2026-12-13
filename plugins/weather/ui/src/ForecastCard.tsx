import {
  Icon,
  Inline,
  intlTag,
  RangeBars,
  Stack,
  stateOf,
  Text,
  useLocale,
  type CardSize,
  type Entity,
} from "@shelter/sdk";
import { deg, iconFor } from "./conditions";
import { useT, wmoKey, type Translate } from "./i18n";
import type { ForecastState } from "./types.gen";

const WIDE = 4;
const TALL = 3;
const TALLER = 4;

export function ForecastCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  const t = useT();
  const w = stateOf<ForecastState>(entity);
  if (!w) return null;
  return (
    <Stack gap={2}>
      <Now w={w} t={t} />
      <Hours w={w} count={size.w >= WIDE ? 6 : 3} />
      {size.h >= TALL && <Facts w={w} t={t} />}
      {size.h >= TALLER && <Days w={w} t={t} />}
    </Stack>
  );
}

function Now({ w, t }: { w: ForecastState; t: Translate }) {
  const c = w.current;
  const today = w.daily[0];
  return (
    <Inline gap={3}>
      <Icon
        icon={iconFor(c.code, c.is_day)}
        size="xl"
        label={t(wmoKey(c.code))}
      />
      <Stack gap={1} grow>
        <Text role="hero">{deg(c.temperature)}</Text>
        <Text role="meta" truncate>
          {t(wmoKey(c.code))}
          {today ? ` · ${deg(today.min)} / ${deg(today.max)}` : ""}
        </Text>
      </Stack>
    </Inline>
  );
}

/** The hours after now: the current hour's forecast would be a second "now" beside the
 * reading (D13). */
export function hoursAhead(w: ForecastState, count: number) {
  const hour = w.current.time.slice(0, 13);
  return w.hourly.filter((h) => h.time.slice(0, 13) > hour).slice(0, count);
}

function Hours({ w, count }: { w: ForecastState; count: number }) {
  return (
    <Inline justify="between" gap={1}>
      {hoursAhead(w, count).map((h) => (
        <Stack key={h.time} gap={1} align="center">
          <Text role="meta">{h.time.slice(11, 13)}</Text>
          <Icon icon={iconFor(h.code, h.is_day)} size="sm" />
          <Text role="body">{deg(h.temperature)}</Text>
        </Stack>
      ))}
    </Inline>
  );
}

const hm = (iso: string) => iso.slice(11, 16);

function Facts({ w, t }: { w: ForecastState; t: Translate }) {
  const c = w.current;
  const today = w.daily[0];
  return (
    <Inline gap={3} wrap>
      <Text role="meta">{t("weather.feels", { temp: deg(c.apparent) })}</Text>
      <Text role="meta">
        {t("weather.humidity", { value: Math.round(c.humidity) })}
      </Text>
      <Text role="meta">
        {t("weather.wind", {
          value: Math.round(c.wind_speed),
          unit: w.units.wind_speed,
        })}
      </Text>
      {/* In words: a 12px glyph for each could not be told apart (D13). */}
      {today && (
        <Text role="meta">
          {t("weather.sunrise", { time: hm(today.sunrise) })}
        </Text>
      )}
      {today && (
        <Text role="meta">
          {t("weather.sunset", { time: hm(today.sunset) })}
        </Text>
      )}
    </Inline>
  );
}

function Days({ w, t }: { w: ForecastState; t: Translate }) {
  const day = new Intl.DateTimeFormat(intlTag(useLocale()), {
    weekday: "short",
    timeZone: "UTC",
  });
  return (
    <RangeBars
      format={deg}
      rows={w.daily.map((d, i) => ({
        key: d.date,
        label:
          i === 0
            ? t("weather.today")
            : day.format(new Date(`${d.date}T12:00:00Z`)),
        icon: iconFor(d.code),
        iconLabel: t(wmoKey(d.code)),
        low: d.min,
        high: d.max,
      }))}
    />
  );
}
