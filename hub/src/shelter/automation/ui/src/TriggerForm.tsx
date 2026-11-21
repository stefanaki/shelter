// The form for one trigger or one condition, and the pickers they share.
import { Chips, Pressable, useHost, useLocale, type EntityOut } from "@shelter/sdk";
import { useId, useMemo, type ReactNode } from "react";
import { DAYS, type Condition, type Trigger } from "./automations";
import { dayName } from "./describe";
import { useT } from "./i18n";
import { NumberInput, OffsetInput, ScalarInput } from "./inputs";
import { crossing, crossingOf, lineOf, statePaths, type Crossing } from "./triggers";
import type { Day } from "./types.gen";
import css from "./automations.module.css";

const OPS = ["is", "is_not", "above", "below"] as const;
const CROSSINGS: Crossing[] = ["changes", "above", "below"];

export function TriggerForm({ trigger: tr, onChange }: { trigger: Trigger; onChange(t: Trigger): void }) {
  const t = useT();
  switch (tr.kind) {
    case "time":
      return (
        <div className="setup-form">
          <Field label={t("auto.at")}>
            <input type="time" value={tr.at} onChange={(e) => e.target.value && onChange({ ...tr, at: e.target.value })} />
          </Field>
          <DaysPicker days={tr.days} onChange={(days) => onChange({ ...tr, days })} />
        </div>
      );
    case "sun":
      return (
        <div className="setup-form">
          <Chips
            label={t("auto.kind.sun")}
            choices={(["sunrise", "sunset"] as const).map((e) => ({ id: e, label: t(`auto.${e}`) }))}
            selected={tr.event}
            onSelect={(e) => onChange({ ...tr, event: e as typeof tr.event })}
          />
          <Field label={t("auto.offset")}>
            <OffsetInput minutes={tr.offset ?? 0} onChange={(offset) => onChange({ ...tr, offset })} />
          </Field>
          <DaysPicker days={tr.days} onChange={(days) => onChange({ ...tr, days })} />
        </div>
      );
    case "state": {
      const how = crossingOf(tr);
      return (
        <div className="setup-form">
          <EntityField
            value={tr.entity}
            onChange={(entity) => onChange({ kind: "state", entity, field: null, was: null, to: null })}
          />
          <FieldOf
            entity={tr.entity}
            value={tr.field ?? ""}
            any
            // Typed, so a change keeps was, to and the line: a reset would come at every key.
            onChange={(field) =>
              onChange(field ? { ...tr, field } : { kind: "state", entity: tr.entity, field: null, was: null, to: null })
            }
          />
          {tr.field && (
            <select aria-label={t("auto.cross")} value={how} onChange={(e) => onChange(crossing(tr, e.target.value as Crossing))}>
              {CROSSINGS.map((c) => (
                <option key={c} value={c}>
                  {t(`auto.cross.${c}`)}
                </option>
              ))}
            </select>
          )}
          {tr.field && how === "changes" && (
            <div className={css.rowFields}>
              <Field label={t("auto.from")}>
                <ScalarInput value={tr.was ?? null} onChange={(was) => onChange({ ...tr, was })} />
              </Field>
              <Field label={t("auto.to")}>
                <ScalarInput value={tr.to ?? null} onChange={(to) => onChange({ ...tr, to })} />
              </Field>
            </div>
          )}
          {tr.field && how === "changes" && <span className="muted small block">{t("auto.valueHint")}</span>}
          {tr.field && how !== "changes" && (
            <Field label={t("auto.line")}>
              <NumberInput value={lineOf(tr)} onChange={(n) => onChange(how === "above" ? { ...tr, above: n } : { ...tr, below: n })} />
            </Field>
          )}
        </div>
      );
    }
  }
}

export function ConditionForm({ condition: c, onChange }: { condition: Condition; onChange(c: Condition): void }) {
  const t = useT();
  switch (c.kind) {
    case "state":
      return (
        <div className="setup-form">
          <EntityField value={c.entity} onChange={(entity) => onChange({ ...c, entity, field: "" })} />
          <FieldOf entity={c.entity} value={c.field} onChange={(field) => onChange({ ...c, field })} />
          <div className={css.rowFields}>
            <select aria-label={t("auto.compare")} value={c.op ?? "is"} onChange={(e) => onChange({ ...c, op: e.target.value as (typeof OPS)[number] })}>
              {OPS.map((op) => (
                <option key={op} value={op}>
                  {t(`auto.op.${op}`)}
                </option>
              ))}
            </select>
            <ScalarInput
              value={c.value}
              label={t("auto.value")}
              placeholder={t("auto.valueHint")}
              onChange={(v) => onChange({ ...c, value: v ?? "" })}
            />
          </div>
        </div>
      );
    case "time":
      return (
        <div className="setup-form">
          <div className={css.rowFields}>
            <Field label={t("auto.after")}>
              <input type="time" value={c.after ?? ""} onChange={(e) => onChange({ ...c, after: e.target.value || null })} />
            </Field>
            <Field label={t("auto.before")}>
              <input type="time" value={c.before ?? ""} onChange={(e) => onChange({ ...c, before: e.target.value || null })} />
            </Field>
          </div>
          <DaysPicker days={c.days} onChange={(days) => onChange({ ...c, days })} />
        </div>
      );
    case "sun":
      return (
        <div className="setup-form">
          <Chips
            label={t("auto.cond.sun")}
            choices={[
              { id: "up", label: t("auto.sunUp") },
              { id: "down", label: t("auto.sunDown") },
            ]}
            selected={c.sun}
            onSelect={(sun) => onChange({ ...c, sun: sun as typeof c.sun })}
          />
        </div>
      );
  }
}

function Field(props: { label: string; children: ReactNode }) {
  return (
    <label className="setup-field">
      <span className="setup-label">{props.label}</span>
      {props.children}
    </label>
  );
}

/** At least one day stays on. */
function DaysPicker(props: { days: Day[] | undefined; onChange(days: [Day, ...Day[]]): void }) {
  const t = useT();
  const locale = useLocale();
  const on = new Set<Day>(props.days ?? DAYS);
  const toggle = (d: Day) => {
    const next = new Set(on);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    const ordered = DAYS.filter((x) => next.has(x));
    if (ordered.length > 0) props.onChange(ordered as [Day, ...Day[]]);
  };
  return (
    <div className="setup-field">
      <span className="setup-label">{t("auto.days")}</span>
      <div className={`chips ${css.days}`} role="group" aria-label={t("auto.days")}>
        {DAYS.map((d) => (
          <Pressable key={d} className="chip" active={on.has(d)} label={dayName(d, locale, "long")} onPress={() => toggle(d)}>
            {dayName(d, locale)}
          </Pressable>
        ))}
      </div>
    </div>
  );
}

/** Anything with a state but scenes and automations, by name. A stored entity of a stopped
 * connection keeps its state, so it stays in the list. */
function EntityField(props: { value: string; onChange(id: string): void }) {
  const t = useT();
  const entities = useHost((s) => s.entities);
  const options = useMemo(
    () =>
      Object.values(entities)
        .filter((e) => e.type !== "automation" && e.state)
        .sort((x, y) => x.name.localeCompare(y.name)),
    [entities],
  );
  const missing = props.value !== "" && !options.some((e) => e.id === props.value);
  return (
    <Field label={t("auto.entity")}>
      <select value={props.value} onChange={(e) => props.onChange(e.target.value)}>
        <option value="">{t("auto.pickEntity")}</option>
        {missing && <option value={props.value}>{props.value}</option>}
        {options.map((e: EntityOut) => (
          <option key={e.id} value={e.id}>
            {e.name} ({e.id})
          </option>
        ))}
      </select>
    </Field>
  );
}

/** A field of the entity's value (`on`) or a dotted path into it (`current.temperature`), typed
 * or picked; empty is "anything about it" when `any`. */
function FieldOf(props: { entity: string; value: string; any?: boolean; onChange(field: string): void }) {
  const t = useT();
  const list = useId();
  const entity = useHost((s) => s.entities[props.entity]);
  const paths = statePaths(entity);
  return (
    <>
      <Field label={t("auto.field")}>
        <input
          type="text"
          list={list}
          value={props.value}
          placeholder={props.any ? t("auto.anyField") : undefined}
          disabled={!props.entity}
          spellCheck={false}
          autoCapitalize="off"
          onChange={(e) => props.onChange(e.target.value.trim())}
        />
      </Field>
      {/* Browsers show the path beside its label: the label is what is there now. */}
      <datalist id={list}>
        {paths.map(([path, value]) => (
          <option key={path} value={path} label={String(value)} />
        ))}
      </datalist>
      <span className="muted small block">{t("auto.fieldHint")}</span>
    </>
  );
}
