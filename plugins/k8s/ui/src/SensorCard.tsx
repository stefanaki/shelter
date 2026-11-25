// One number of the cluster (`k8s.sensor`): the card's hero, or a headline on the page.
import {
  formatNumber,
  isLive,
  Stat,
  stateOf,
  useLocale,
  type Entity,
} from "@shelter/sdk";
import { useT } from "./i18n";
import type { SensorState } from "./types.gen";

export function SensorCard({ entity }: { entity: Entity }) {
  return <SensorStat entity={entity} />;
}

export function SensorStat({
  entity,
  label,
  card,
}: {
  entity: Entity;
  label?: string;
  card?: boolean;
}) {
  const locale = useLocale();
  const t = useT();
  const v = stateOf<SensorState>(entity);
  const raw = v?.value;
  const shown =
    typeof raw === "number" ? formatNumber(raw, locale) : (raw ?? "—");
  const hint = isLive(entity)
    ? undefined
    : entity.state?.status === "restored"
      ? t("entity.stale")
      : t("entity.unavailable");
  return (
    <Stat label={label} value={shown} unit={v?.unit} hint={hint} card={card} />
  );
}
