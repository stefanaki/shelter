// One number from a `k8s.sensor` entity: a stat tile (no chart).
import { cx, isLive, reveal, stateOf, useFocusable, useLocale, type EntityOut } from "@shelter/sdk";
import { formatValue } from "./format";
import { useT } from "./i18n";
import type { Sensor } from "./types.gen";
import css from "./k8s.module.css";

export function Stat({ entity, label }: { entity: EntityOut; label?: string }) {
  const locale = useLocale();
  const t = useT();
  const { ref, focused } = useFocusable<object, HTMLElement>({ onFocus: reveal });
  const v = stateOf<Sensor>(entity);
  const raw = v?.value;
  const shown = typeof raw === "number" ? formatValue(raw, null, locale) : (raw ?? "—");
  const live = isLive(entity);
  return (
    <article
      ref={ref}
      className={cx("card", css.stat, !live && "unavailable", focused && "focused")}
      data-entity={entity.id}
    >
      <p className={css.statLabel}>{label || entity.name}</p>
      <p className={css.statValue}>
        {shown}
        {v?.unit && <span className={css.statUnit}>{v.unit}</span>}
      </p>
      {!live && (
        <p className="card-sub">
          {entity.state?.status === "restored" ? t("entity.stale") : t("entity.unavailable")}
        </p>
      )}
    </article>
  );
}
