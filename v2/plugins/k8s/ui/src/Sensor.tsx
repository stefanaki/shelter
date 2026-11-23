// One number of the cluster (`k8s.sensor`): the card's hero, or a headline on the page.
import { formatNumber, isLive, Stat, stateOf, useLocale, type EntityOut } from "@shelter/sdk";
import { useT } from "./i18n";
import type { Sensor } from "./types.gen";

export function SensorStat({ entity, label, card }: { entity: EntityOut; label?: string; card?: boolean }) {
  const locale = useLocale();
  const t = useT();
  const v = stateOf<Sensor>(entity);
  const raw = v?.value;
  const shown = typeof raw === "number" ? formatNumber(raw, locale) : (raw ?? "—");
  const hint = isLive(entity) ? undefined : entity.state?.status === "restored" ? t("entity.stale") : t("entity.unavailable");
  return <Stat label={label} value={shown} unit={v?.unit} hint={hint} card={card} />;
}
