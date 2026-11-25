// The forecast's card: now, then the next hours, the details and the next days as it grows.
// Its largest size holds the whole forecast, so it has no detail of its own (U9).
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
import { SunHorizonIcon } from "@phosphor-icons/react";
import { deg, iconFor } from "./conditions";
import { useT, wmoKey, type Translate } from "./i18n";
import type { ForecastState } from "./types.gen";

/** From this width a card shows six hours, else three; from TALL the details; from TALLER the days. */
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
      <Hours w={w} t={t} count={size.w >= WIDE ? 6 : 3} />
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

function Hours({
  w,
  t,
  count,
}: {
  w: ForecastState;
  t: Translate;
  count: number;
}) {
  return (
    <Inline justify="between" gap={1}>
      {w.hourly.slice(0, count).map((h, i) => (
        <Stack key={h.time} gap={1} align="center">
          <Text role="meta">
            {i === 0 ? t("weather.now") : h.time.slice(11, 13)}
          </Text>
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
      {today && (
        <Inline gap={1}>
          <Icon
            icon={SunHorizonIcon}
            size="sm"
            tone="muted"
            label={t("weather.sunrise")}
          />
          <Text role="meta">{hm(today.sunrise)}</Text>
          <Icon
            icon={SunHorizonIcon}
            size="sm"
            tone="muted"
            label={t("weather.sunset")}
          />
          <Text role="meta">{hm(today.sunset)}</Text>
        </Inline>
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
        low: d.min,
        high: d.max,
      }))}
    />
  );
}
