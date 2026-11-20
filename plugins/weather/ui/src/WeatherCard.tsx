// The forecast's card: now, today's range and the next hours.
import { CardShell, stateOf, type EntityOut } from "@shelter/sdk";
import { useT, wmoKey } from "./i18n";
import type { Forecast } from "./types.gen";
import { WeatherIcon } from "./WeatherIcon";
import css from "./card.module.css";

export function WeatherCard({ entity }: { entity: EntityOut }) {
  const t = useT();
  const v = stateOf<Forecast>(entity);
  if (!v) return null;
  const c = v.current;
  const today = v.daily[0];
  const deg = (n: number) => `${Math.round(n)}°`;
  return (
    <CardShell entity={entity} className="weather" title={v.location} subtitle={t(wmoKey(c.code))}>
      <div className={css.weatherNow}>
        <WeatherIcon code={c.code} day={c.is_day} className={css.weatherIcon} />
        <span className={css.weatherTemp}>{deg(c.temperature)}</span>
        {today && (
          <span className={css.weatherRange}>
            {deg(today.min)} / {deg(today.max)}
          </span>
        )}
      </div>
      <div className={css.weatherHours}>
        {v.hourly.slice(0, 6).map((h, i) => (
          <div key={h.time} className={css.weatherHour}>
            <span>{i === 0 ? t("weather.now") : h.time.slice(11, 13)}</span>
            <WeatherIcon code={h.code} day={h.is_day} />
            <span>{deg(h.temperature)}</span>
          </div>
        ))}
      </div>
    </CardShell>
  );
}
