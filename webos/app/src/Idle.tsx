// The idle screen: a big clock and the date, dimmed at night, and what is paused on the
// screen, if anything.
import { useEffect, useState } from "react";
import type { Locale } from "./api.gen";
import { intlTag, type Translate } from "./i18n";
import { nightDim } from "./time";

const pad = (n: number) => String(n).padStart(2, "0");

export function Idle({
  t,
  locale,
  paused = null,
  hint = false,
}: {
  t: Translate;
  locale: Locale;
  /** What is paused behind the idle screen: an item, or a camera by its name. */
  paused?: { title: string; subtitle?: string | null } | null;
  /** Shows that the remote does nothing here. */
  hint?: boolean;
}) {
  const now = useNow();
  const tag = intlTag(locale);
  const weekday = new Intl.DateTimeFormat(tag, { weekday: "long" }).format(now);
  const date = new Intl.DateTimeFormat(tag, {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);

  return (
    <div className="idle" data-idle>
      <section>
        <div className="clock">
          {pad(now.getHours())}
          <span className="muted">:</span>
          {pad(now.getMinutes())}
          <span className="seconds muted">{pad(now.getSeconds())}</span>
        </div>
        <div className="date">
          <strong>{weekday}</strong>, {date}
        </div>
      </section>
      {paused && (
        <section className="paused" data-paused>
          <span className="badge">{t("player.paused")}</span>
          <span className="title">{paused.title}</span>
          {paused.subtitle && <span className="muted">{paused.subtitle}</span>}
        </section>
      )}
      <div className="night" style={{ opacity: nightDim(now) }} />
      <div role="status" className="toast" data-hint={hint || undefined}>
        {t("tv.usePhone")}
      </div>
    </div>
  );
}

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
