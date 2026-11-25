// An automation's last runs: when, why, how it went, and which steps failed.
import {
  Badge,
  ErrorState,
  List,
  ListRow,
  Section,
  stepLabel,
  Text,
  useHost,
  useLocale,
} from "@shelter/sdk";
import { useEffect, useState } from "react";
import { automation, when } from "./automations";
import { useT, type MessageKey } from "./i18n";
import type { Run, StepResult } from "./types.gen";

const LIMIT = 10;

const BADGE = {
  ok: "secondary",
  partial: "outline",
  failed: "destructive",
} as const;

/** `lastRun` changes when it ran again: the list loads anew. */
export function Runs({ id, lastRun }: { id: string; lastRun: number | null }) {
  const t = useT();
  const locale = useLocale();
  const entities = useHost((s) => s.entities);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    automation
      .query(id, "automation.automation.runs", { limit: LIMIT })
      .then((got) => {
        if (!alive) return;
        setRuns(got);
        setError(null);
      })
      .catch(
        (err: unknown) =>
          alive && setError(err instanceof Error ? err.message : String(err)),
      );
    return () => {
      alive = false;
    };
  }, [id, lastRun]);

  const step = (s: StepResult) =>
    s.op
      ? stepLabel(
          { target: s.target ?? null, op: s.op, args: s.args ?? {} },
          entities,
        )
      : t("auto.wait", { seconds: s.delay ?? 0 });

  return (
    <Section title={t("auto.runs")}>
      {error !== null && <ErrorState message={error} />}
      {runs?.length === 0 && <Text role="muted">{t("auto.noRuns")}</Text>}
      {!!runs?.length && (
        <List label={t("auto.runs")}>
          {runs.map((r) => (
            <ListRow
              key={r.id}
              title={when(r.started_at, locale)}
              meta={
                <>
                  <span>
                    {r.cause === "by hand" ? t("auto.byHand") : r.cause}
                  </span>
                  {r.steps
                    .filter((s) => !s.ok)
                    .map((s, i) => (
                      <span key={i}>
                        {step(s)}: {s.error}
                      </span>
                    ))}
                </>
              }
              actions={
                <Badge variant={BADGE[r.outcome]}>
                  {t(`auto.outcome.${r.outcome}` as MessageKey)}
                </Badge>
              }
            />
          ))}
        </List>
      )}
    </Section>
  );
}
