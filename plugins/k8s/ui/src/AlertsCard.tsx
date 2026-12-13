import {
  Icon,
  Inline,
  Stack,
  stateOf,
  Text,
  useNow,
  type CardSize,
  type Entity,
  type IconTone,
  type IconType,
  type TableData,
  type Tone,
  signalTone,
} from "@shelter/sdk";
import {
  InfoIcon,
  WarningCircleIcon,
  WarningOctagonIcon,
} from "@phosphor-icons/react";
import { useT, type MessageKey, type Translate } from "./i18n";
import type { Alert, AlertsState } from "./types.gen";

interface Severity {
  key: MessageKey;
  icon: IconType;
  tone: IconTone;
}

const CRITICAL: Severity = {
  key: "alerts.critical",
  icon: WarningOctagonIcon,
  tone: "destructive",
};
const SEVERITY = new Map<string, Severity>([
  ["critical", CRITICAL],
  ["error", CRITICAL],
  [
    "warning",
    { key: "alerts.warning", icon: WarningCircleIcon, tone: "warning" },
  ],
]);
const OTHER: Severity = { key: "alerts.info", icon: InfoIcon, tone: "info" };

const SUMMARY_FROM_W = 4;

const severityOf = (a: Alert): Severity => SEVERITY.get(a.severity) ?? OTHER;

/** An alarm while a critical alert fires, a warning while only warnings do; info alone, or
 * none, no tone. */
export function alertsTone(entity: Entity): Tone | null {
  const tones = new Set(
    (stateOf<AlertsState>(entity)?.alerts ?? []).map((a) => severityOf(a).tone),
  );
  if (tones.has("destructive")) return signalTone("alarm");
  return tones.has("warning") ? signalTone("warning") : null;
}

function since(seconds: number, now: number, t: Translate): string {
  const mins = Math.max(0, Math.floor((now / 1000 - seconds) / 60));
  if (mins < 60) return t("time.minutes", { n: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 48) return t("time.hours", { n: hours });
  return t("time.days", { n: Math.floor(hours / 24) });
}

export function AlertsCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  const t = useT();
  const now = useNow(60_000).getTime();
  const alerts = stateOf<AlertsState>(entity)?.alerts ?? [];
  return (
    <Stack gap={3}>
      <Text role="value">
        {alerts.length
          ? t("alerts.count", { n: alerts.length })
          : t("alerts.none")}
      </Text>
      {alerts.map((a) => {
        const sev = severityOf(a);
        return (
          <Inline key={a.id} gap={2} align="start">
            <Icon icon={sev.icon} size="sm" tone={sev.tone} />
            <Stack gap={0} grow>
              <Text truncate>{a.name}</Text>
              {a.namespace && (
                <Text role="meta" truncate>
                  {a.namespace}
                </Text>
              )}
              {size.w >= SUMMARY_FROM_W && a.summary && (
                <Text role="meta">{a.summary}</Text>
              )}
            </Stack>
            <Stack gap={0} align="end">
              <Text role="meta">{t(sev.key)}</Text>
              <Text role="meta">{since(a.since, now, t)}</Text>
            </Stack>
          </Inline>
        );
      })}
    </Stack>
  );
}

export function useAlertsTable(entity: Entity | undefined): TableData | null {
  const t = useT();
  const now = useNow(60_000).getTime();
  const value = stateOf<AlertsState>(entity);
  if (!value) return null;
  const column = (
    key: string,
    label: MessageKey,
    align: "start" | "end" = "start",
  ) => ({ key, label: t(label), align });
  return {
    kind: "table",
    columns: [
      column("name", "alerts.name"),
      column("namespace", "alerts.namespace"),
      column("severity", "alerts.severity"),
      column("since", "alerts.since", "end"),
      column("summary", "alerts.summary"),
    ],
    rows: value.alerts.map((a) => ({
      name: a.name,
      namespace: a.namespace ?? "",
      severity: t(severityOf(a).key),
      since: since(a.since, now, t),
      summary: a.summary ?? "",
    })),
  };
}
