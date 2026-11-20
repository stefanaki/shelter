// When an automation runs: its triggers (any one fires it, D18) and the conditions that must
// hold. Without triggers it is a scene (D14), and conditions do not apply.
import { X } from "lucide-react";
import { Pressable } from "@shelter/sdk";
import type { ReactNode } from "react";
import type { Condition, Trigger } from "./automations";
import { useT } from "./i18n";
import { ConditionForm, TriggerForm } from "./TriggerForm";
import { CONDITION_KINDS, MAX_CONDITIONS, MAX_TRIGGERS, newCondition, newTrigger, TRIGGER_KINDS } from "./triggers";
import css from "./automations.module.css";

export function WhenEditor(props: {
  triggers: Trigger[];
  conditions: Condition[];
  onChange(patch: { triggers?: Trigger[]; conditions?: Condition[] }): void;
}) {
  const t = useT();
  const { triggers, conditions, onChange } = props;
  return (
    <>
      <h2>{t("auto.when")}</h2>
      {triggers.length === 0 && <p className="muted">{t("auto.noTriggers")}</p>}
      <Items
        name={t("auto.when")}
        items={triggers}
        label={(tr) => t(`auto.kind.${tr.kind}`)}
        form={(tr, change) => <TriggerForm trigger={tr} onChange={change} />}
        onChange={(next) => onChange({ triggers: next })}
      />
      {triggers.length < MAX_TRIGGERS && (
        <div className="actions wrap">
          {TRIGGER_KINDS.map((k) => (
            <Pressable key={k} className="button" onPress={() => onChange({ triggers: [...triggers, newTrigger(k)] })}>
              + {t(`auto.kind.${k}`)}
            </Pressable>
          ))}
        </div>
      )}

      {triggers.length > 0 && (
        <>
          <h2>{t("auto.onlyIf")}</h2>
          {conditions.length === 0 && <p className="muted">{t("auto.always")}</p>}
          <Items
            name={t("auto.onlyIf")}
            items={conditions}
            label={(c) => t(`auto.cond.${c.kind}`)}
            form={(c, change) => <ConditionForm condition={c} onChange={change} />}
            onChange={(next) => onChange({ conditions: next })}
          />
          {conditions.length < MAX_CONDITIONS && (
            <div className="actions wrap">
              {CONDITION_KINDS.map((k) => (
                <Pressable
                  key={k}
                  className="button"
                  onPress={() => onChange({ conditions: [...conditions, newCondition(k)] })}
                >
                  + {t(`auto.cond.${k}`)}
                </Pressable>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

/** Each item's kind, its form and a way to remove it. */
function Items<T>(props: {
  name: string;
  items: T[];
  label(item: T): string;
  form(item: T, change: (next: T) => void): ReactNode;
  onChange(items: T[]): void;
}) {
  const t = useT();
  const { items, onChange } = props;
  return (
    <ul className={`list ${css.whenList}`} aria-label={props.name}>
      {items.map((item, i) => (
        <li key={i} className={css.when}>
          <span className={css.whenHead}>
            <span className="setup-label">{props.label(item)}</span>
            <Pressable className="button icon" label={t("auto.remove")} onPress={() => onChange(items.filter((_, j) => j !== i))}>
              <X size="1.25em" aria-hidden />
            </Pressable>
          </span>
          {props.form(item, (next) => onChange(items.map((x, j) => (j === i ? next : x))))}
        </li>
      ))}
    </ul>
  );
}
