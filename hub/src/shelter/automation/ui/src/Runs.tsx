// An automation's last runs: when, why, and which steps failed.
import { stepLabel, useHost, useLocale } from "@shelter/sdk";
import { useEffect, useState } from "react";
import { when } from "./automations";
import { useT, type MessageKey } from "./i18n";
import type { Run, StepResult } from "./types.gen";
import css from "./automations.module.css";

const LIMIT = 10;

/** `lastRun` changes when it ran again: the list loads anew. */
export function Runs({ automation, lastRun }: { automation: string; lastRun: number | null }) {
  const t = useT();
  const locale = useLocale();
  const entities = useHost((s) => s.entities);
  const query = useHost((s) => s.query);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    query("automation.runs", { automation, limit: LIMIT })
      .then((got) => {
        if (!alive) return;
        setRuns(got as Run[]);
        setError(null);
      })
      .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
  }, [query, automation, lastRun]);

  const step = (s: StepResult) =>
    s.op ? stepLabel({ action: s.op, args: s.args ?? {} }, entities) : t("auto.wait", { seconds: s.delay ?? 0 });

  return (
    <>
      <h2>{t("auto.runs")}</h2>
      {error !== null && <p className="muted">{error}</p>}
      {runs?.length === 0 && <p className="muted">{t("auto.noRuns")}</p>}
      {!!runs?.length && (
        <ul className={`list ${css.runs}`}>
          {runs.map((r) => (
            <li key={r.id}>
              <span>
                {when(r.started_at, locale)} · {t(`auto.outcome.${r.outcome}` as MessageKey)}
                <span className="muted small block">{r.cause === "by hand" ? t("auto.byHand") : r.cause}</span>
                {r.steps
                  .filter((s) => !s.ok)
                  .map((s, i) => (
                    <span key={i} className={`small block ${css.runError}`}>
                      {step(s)}: {s.error}
                    </span>
                  ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
