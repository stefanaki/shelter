// Idle mode: a big clock, what plugins show on the idle screen (the forecast), dimmed at
// night (ported from the prototype).
import { intlTag, useNow } from "@shelter/sdk";
import { useHub } from "../core/hub";
import { IdleSlots } from "../host/Slot";
import { nightDim } from "./night";

export function Idle({ hint }: { hint: boolean }) {
  const now = useNow(1000);
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const order = useHub((s) => s.order);
  const entities = useHub.getState().entities; // which ones, not their state: slots read that
  const tag = intlTag(locale);

  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  const weekday = new Intl.DateTimeFormat(tag, { weekday: "long" }).format(now);
  const date = new Intl.DateTimeFormat(tag, { day: "numeric", month: "long", year: "numeric" }).format(now);

  return (
    <div className="idle">
      <div className="idle-screen">
        <section className="idle-clock">
          <div className="idle-time">
            {hh}
            <span className="colon">:</span>
            {mm}
            <span className="sec">{ss}</span>
          </div>
          <div className="idle-date">
            <b>{weekday}</b>, {date}
          </div>
        </section>
        <IdleSlots entities={order.flatMap((id) => (entities[id] ? [entities[id]] : []))} />
      </div>
      <div className="idle-dim" style={{ opacity: nightDim(now) }} />
      <div className={hint ? "idle-hint show" : "idle-hint"}>{t("tv.idleHint")}</div>
    </div>
  );
}
