// The cards on home. A scene's: how its last run went, and Run. Guests run scenes too; owners
// make and change them on the Automations page. An automation's: whether it is on, when it
// runs, and its switch.
import {
  Button,
  isLive,
  Spinner,
  Stack,
  Inline,
  Switch,
  Text,
  useLocale,
  useNow,
  useRole,
  type Entity,
} from "@shelter/sdk";
import { PlayIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { ago, automation, status, stepCount, valueOf } from "./automations";
import { useSummary } from "./describe";
import { useT } from "./i18n";

export function SceneCard({ entity }: { entity: Entity }) {
  const t = useT();
  const locale = useLocale();
  const [sent, setSent] = useState(false); // until the hub says it is running
  useNow(60_000); // "ran 5 minutes ago" moves on
  const v = valueOf(entity);
  if (!v) return null;
  const running = !!v.running || sent;
  const failed = v.last_outcome === "partial" || v.last_outcome === "failed";

  const run = () => {
    setSent(true);
    void automation
      .call(entity.id, "automation.automation.run", {})
      .catch(() => undefined)
      .finally(() => setSent(false));
  };

  const error = v.last_error ?? "";
  const subtitle = running
    ? t("scene.running")
    : failed
      ? error
        ? t(v.last_outcome === "partial" ? "scene.partial" : "scene.failed", {
            error,
          })
        : t(
            v.last_outcome === "partial"
              ? "auto.outcome.partial"
              : "auto.outcome.failed",
          )
      : v.last_run
        ? t("scene.ran", { when: ago(v.last_run, locale, t) })
        : stepCount(v.steps ?? 0, t);

  return (
    <Stack gap={3} justify="between" grow>
      <Text role="muted">{subtitle}</Text>
      <Button disabled={running || !isLive(entity)} onClick={run}>
        {running ? <Spinner aria-hidden /> : <PlayIcon aria-hidden />}
        {t("scene.run")}
      </Button>
    </Stack>
  );
}

/** Owners only change an automation and read its definition; a guest shown one (D10) sees
 * whether it is on and the hub's summary. */
export function AutomationCard({ entity }: { entity: Entity }) {
  const t = useT();
  const locale = useLocale();
  const owner = useRole() === "owner";
  useNow(60_000);
  const v = valueOf(entity);
  if (!v) return null;
  const on = v.enabled !== false;
  return (
    <Stack gap={2}>
      <Inline justify="between" gap={3}>
        <Text role="value">{on ? t("auto.enabled") : t("auto.off")}</Text>
        {owner && <EnableSwitch id={entity.id} on={on} />}
      </Inline>
      {owner ? (
        <Summary id={entity.id} summary={v.summary ?? null} />
      ) : (
        v.summary && <Text role="muted">{v.summary}</Text>
      )}
      <Text role="meta">{status(v, locale, t)}</Text>
    </Stack>
  );
}

function Summary({ id, summary }: { id: string; summary: string | null }) {
  const text = useSummary(id, summary);
  return text ? <Text role="muted">{text}</Text> : null;
}

/** Switches an automation on or off, shown at once. */
export function EnableSwitch({ id, on }: { id: string; on: boolean }) {
  const t = useT();
  return (
    <Switch
      checked={on}
      aria-label={t("auto.enabled")}
      onCheckedChange={() =>
        void automation
          .call(
            id,
            "automation.automation.enable",
            { enabled: !on },
            { optimistic: { entityId: id, patch: { enabled: !on } } },
          )
          .catch(() => undefined)
      }
    />
  );
}
