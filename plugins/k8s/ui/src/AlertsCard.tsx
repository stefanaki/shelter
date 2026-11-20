// Firing alerts (`k8s.alerts`). Severity shows as an icon and a word, never as color alone.
import { CardShell, cx, stateOf, useNow, type EntityOut } from "@shelter/sdk";
import { CircleAlert, Info, OctagonAlert, type LucideIcon } from "lucide-react";
import { useT, type MessageKey, type Translate } from "./i18n";
import type { Alerts } from "./types.gen";
import css from "./k8s.module.css";

interface Severity {
  key: MessageKey;
  icon: LucideIcon;
  className?: string;
}

const SEVERITY: Record<string, Severity> = {
  critical: { key: "alerts.critical", icon: OctagonAlert, className: css.critical },
  error: { key: "alerts.critical", icon: OctagonAlert, className: css.critical },
  warning: { key: "alerts.warning", icon: CircleAlert, className: css.warning },
  info: { key: "alerts.info", icon: Info },
};
const OTHER: Severity = { key: "alerts.info", icon: Info };

/** How long ago `seconds` (unix) was, at `now` (ms). */
export function since(seconds: number, now: number, t: Translate): string {
  const mins = Math.max(0, Math.floor((now / 1000 - seconds) / 60));
  if (mins < 60) return t("time.minutes", { n: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 48) return t("time.hours", { n: hours });
  return t("time.days", { n: Math.floor(hours / 24) });
}

export function AlertsCard({ entity }: { entity: EntityOut }) {
  const t = useT();
  const now = useNow(60_000).getTime();
  const alerts = stateOf<Alerts>(entity)?.alerts ?? [];
  const subtitle = alerts.length ? t("alerts.count", { n: alerts.length }) : t("alerts.none");
  return (
    <CardShell entity={entity} className={css.alerts} subtitle={subtitle}>
      {alerts.length > 0 && (
        <ul className={css.alertList}>
          {alerts.map((a) => {
            const sev = (Object.hasOwn(SEVERITY, a.severity) && SEVERITY[a.severity]) || OTHER;
            return (
              <li key={a.id} className={cx(css.alert, sev.className)}>
                <span className={css.alertSev} aria-hidden="true">
                  <sev.icon size="1em" aria-hidden />
                </span>
                <div className={css.alertText}>
                  <p className={css.alertName}>
                    {a.name}
                    {a.namespace && <span className="muted"> · {a.namespace}</span>}
                  </p>
                  {a.summary && <p className={cx(css.alertSummary, "muted")}>{a.summary}</p>}
                </div>
                <span className={css.alertMeta}>
                  <span className={css.alertSevword}>{t(sev.key)}</span>
                  <span className="muted">{since(a.since, now, t)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </CardShell>
  );
}
