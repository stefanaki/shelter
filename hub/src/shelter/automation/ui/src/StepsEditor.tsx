// The steps of a scene or an automation: operation calls and waits, in order.
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Pressable, stepLabel, useHost } from "@shelter/sdk";
import { useEffect, useState } from "react";
import { isDelay, type Step } from "./automations";
import { useT } from "./i18n";
import { StepForm, WaitForm } from "./StepForm";
import type { StepOperation } from "./types.gen";
import css from "./automations.module.css";

const NEW_WAIT_S = 5;

type Editing = number | "step" | "wait" | null;

export function StepsEditor({ steps, onChange }: { steps: Step[]; onChange(steps: Step[]): void }) {
  const t = useT();
  const entities = useHost((s) => s.entities);
  const query = useHost((s) => s.query);
  const [operations, setOperations] = useState<StepOperation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);

  useEffect(() => {
    let alive = true;
    query("automation.operations", {})
      .then((got) => alive && setOperations(got as StepOperation[]))
      .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
  }, [query]);

  const put = (i: number, step: Step) => onChange(steps.map((s, j) => (j === i ? step : s)));
  const move = (i: number, by: number) => {
    const next = [...steps];
    next.splice(i + by, 0, ...next.splice(i, 1));
    onChange(next);
  };
  const remove = (i: number) => onChange(steps.filter((_, j) => j !== i));
  const add = (step: Step) => {
    onChange([...steps, step]);
    setEditing(null);
  };
  const cancel = () => setEditing(null);
  // One form at a time: moving steps under an open form would save it over another step.
  const busy = editing !== null;

  const form = (initial: Step | null, done: (s: Step) => void) =>
    initial && isDelay(initial) ? (
      <WaitForm initial={initial.delay} onDone={(delay) => done({ delay })} onCancel={cancel} />
    ) : (
      <StepForm operations={operations} initial={initial} onDone={done} onCancel={cancel} />
    );

  return (
    <>
      <h2>{t("auto.steps")}</h2>
      {error !== null && <p className="muted">{error}</p>}
      {steps.length === 0 && editing === null && <p className="muted">{t("auto.noSteps")}</p>}
      <ol className={css.steps}>
        {steps.map((s, i) => (
          <li key={i} className={css.step}>
            {editing === i ? (
              form(s, (step) => {
                put(i, step);
                setEditing(null);
              })
            ) : (
              <div className={css.stepRow}>
                <button type="button" className={css.stepWhat} disabled={busy} onClick={() => setEditing(i)}>
                  <span className={css.stepN}>{i + 1}</span>
                  {isDelay(s)
                    ? t("auto.wait", { seconds: s.delay })
                    : stepLabel({ action: s.op, args: s.args ?? {} }, entities)}
                </button>
                <span className={css.stepTools}>
                  <Pressable className="button icon" label={t("auto.up")} disabled={busy || i === 0} onPress={() => move(i, -1)}>
                    <ArrowUp size="1.25em" aria-hidden />
                  </Pressable>
                  <Pressable
                    className="button icon"
                    label={t("auto.down")}
                    disabled={busy || i === steps.length - 1}
                    onPress={() => move(i, 1)}
                  >
                    <ArrowDown size="1.25em" aria-hidden />
                  </Pressable>
                  <Pressable className="button icon" label={t("auto.remove")} disabled={busy} onPress={() => remove(i)}>
                    <X size="1.25em" aria-hidden />
                  </Pressable>
                </span>
              </div>
            )}
          </li>
        ))}
      </ol>
      {editing === "step" && form(null, add)}
      {editing === "wait" && form({ delay: NEW_WAIT_S }, add)}
      {editing === null && (
        <div className="actions wrap">
          <Pressable className="button" onPress={() => setEditing("step")}>
            {t("auto.addStep")}
          </Pressable>
          <Pressable className="button" onPress={() => setEditing("wait")}>
            {t("auto.addWait")}
          </Pressable>
        </div>
      )}
    </>
  );
}
