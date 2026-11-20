// The forecast on the TV's idle screen: now (beside the clock), the next hours and the next
// days (below it), and the sky tinted by the weather (ported from the prototype).
import { Sunrise, Sunset } from "lucide-react";
import { IdleArea, IdleSky, intlTag, stateOf, useLocale, type EntityOut, type Sky } from "@shelter/sdk";
import { useT, wmoKey, type Translate } from "./i18n";
import type { Forecast } from "./types.gen";
import { kindOf, WeatherIcon } from "./WeatherIcon";
import s from "./forecast.module.css";

export function IdleForecast({ entity }: { entity: EntityOut }) {
  const t = useT();
  const tag = intlTag(useLocale());
  const w = stateOf<Forecast>(entity);
  if (!w) return null;
  return (
    <>
      <IdleSky sky={sky(w)} />
      <IdleArea area="side">
        <Now w={w} t={t} />
      </IdleArea>
      <IdleArea area="foot">
        <div className={s.foot}>
          <Hours w={w} t={t} />
          <Days w={w} t={t} tag={tag} />
        </div>
      </IdleArea>
    </>
  );
}

export function sky(w: Forecast): Sky {
  const k = kindOf(w.current.code);
  if (!w.current.is_day) return "night";
  if (k === "clear" || k === "partly") return "clear";
  if (k === "storm") return "storm";
  return "grey";
}

const deg = (n: number) => `${Math.round(n)}°`;
const hm = (iso: string) => iso.slice(11, 16);

function Now({ w, t }: { w: Forecast; t: Translate }) {
  const c = w.current;
  const today = w.daily[0];
  return (
    <section className={s.now}>
      <div className={s.place}>{w.location}</div>
      <div className={s.main}>
        <WeatherIcon code={c.code} day={c.is_day} />
        <div className={s.temp}>
          {Math.round(c.temperature)}
          <sup>°</sup>
        </div>
      </div>
      <div className={s.cond}>{t(wmoKey(c.code))}</div>
      <div className={s.facts}>
        <span>{t("weather.feels", { temp: deg(c.apparent) })}</span>
        <span>{t("weather.humidity", { value: Math.round(c.humidity) })}</span>
        <span>{t("weather.wind", { value: Math.round(c.wind_speed), unit: w.units.wind_speed })}</span>
        {today && (
          <span>
            <Sunrise size="1em" aria-hidden /> <b>{hm(today.sunrise)}</b> <Sunset size="1em" aria-hidden /> <b>{hm(today.sunset)}</b>
          </span>
        )}
      </div>
    </section>
  );
}

function Hours({ w, t }: { w: Forecast; t: Translate }) {
  return (
    <section className={s.hours}>
      {w.hourly.slice(0, 12).map((h, i) => (
        <div key={h.time} className={i === 0 ? `${s.hour} ${s.current}` : s.hour}>
          <div className={s.h}>{i === 0 ? t("weather.now") : h.time.slice(11, 13)}</div>
          <WeatherIcon code={h.code} day={h.is_day} />
          <div className={s.t}>{deg(h.temperature)}</div>
          <div className={s.p}>{h.precip_prob != null && h.precip_prob >= 20 ? `${h.precip_prob}%` : ""}</div>
        </div>
      ))}
    </section>
  );
}

function Days({ w, t, tag }: { w: Forecast; t: Translate; tag: string }) {
  const lo = Math.min(...w.daily.map((d) => d.min));
  const hi = Math.max(...w.daily.map((d) => d.max));
  const span = Math.max(1, hi - lo);
  const fmt = new Intl.DateTimeFormat(tag, { weekday: "short", timeZone: "UTC" });
  return (
    <section className={s.days}>
      {w.daily.map((d, i) => (
        <div key={d.date} className={s.day}>
          <span className={s.n}>{i === 0 ? t("weather.today") : fmt.format(new Date(`${d.date}T12:00:00Z`))}</span>
          <WeatherIcon code={d.code} />
          <span className={s.lo}>{deg(d.min)}</span>
          <div className={s.bar}>
            <i
              style={{
                left: `${((d.min - lo) / span) * 100}%`,
                width: `${Math.max(((d.max - d.min) / span) * 100, 3)}%`,
              }}
            />
          </div>
          <span>{deg(d.max)}</span>
        </div>
      ))}
    </section>
  );
}
