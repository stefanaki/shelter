// Idle mode: a big clock and what plugins show on the idle screen (the forecast), dimmed at
// night.
import { intlTag, useNow } from "@shelter/sdk";
import { cn } from "@shelter/sdk/lib/utils";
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
    <div className="idle absolute inset-0 isolate flex flex-col justify-between p-16" data-idle>
      <section className="flex flex-col gap-2">
        <div className="flex items-baseline font-mono text-9xl font-light tabular-nums leading-none">
          {hh}
          <span className="text-muted-foreground">:</span>
          {mm}
          <span className="ml-4 text-4xl text-muted-foreground">{ss}</span>
        </div>
        <div className="text-2xl text-muted-foreground">
          <span className="font-medium text-foreground">{weekday}</span>, {date}
        </div>
      </section>
      <div className="flex min-w-0 flex-col gap-6">
        <IdleSlots entities={order.flatMap((id) => (entities[id] ? [entities[id]] : []))} />
      </div>
      {/* Dims the screen at night; the opacity follows the clock. */}
      <div className="pointer-events-none absolute inset-0 bg-background" style={{ opacity: nightDim(now) }} />
      <div
        role="status"
        data-hint={hint || undefined}
        className={cn(
          "absolute bottom-10 left-1/2 -translate-x-1/2 rounded-full border bg-popover px-6 py-2 text-base text-popover-foreground opacity-0",
          hint && "opacity-100",
        )}
      >
        {t("tv.idleHint")}
      </div>
    </div>
  );
}
