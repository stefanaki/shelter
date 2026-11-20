// The form for one trigger or one condition, and the inputs they share.
import { Chips, Pressable, useHost, useLocale, type EntityOut } from "@shelter/sdk";
import { useMemo, useState, type ReactNode } from "react";
import { DAYS, type Condition, type Trigger } from "./automations";
import { dayName, showScalar } from "./describe";
import { useT } from "./i18n";
import { parseScalar, stateFields } from "./triggers";
import type { Day, Scalar } from "./types.gen";
import css from "./automations.module.css";

const OPS = ["is", "is_not", "above", "below"] as const;
const MAX_OFFSET = 240;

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
    case "state":
      return (
        <div className="setup-form">
          <EntityField value={tr.entity} onChange={(entity) => onChange({ ...tr, entity, field: null, was: null, to: null })} />
          <FieldOf
            entity={tr.entity}
            value={tr.field ?? ""}
            any
            onChange={(field) => onChange({ ...tr, field: field || null, was: null, to: null })}
          />
          {tr.field && (
            <div className={css.rowFields}>
              <Field label={t("auto.from")}>
                <ScalarInput value={tr.was ?? null} onChange={(was) => onChange({ ...tr, was })} />
              </Field>
              <Field label={t("auto.to")}>
                <ScalarInput value={tr.to ?? null} onChange={(to) => onChange({ ...tr, to })} />
              </Field>
            </div>
          )}
          {tr.field && <span className="muted small block">{t("auto.valueHint")}</span>}
        </div>
      );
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

/** One field of the entity's value (`on`, `brightness`, …); `any` offers "anything about it". */
function FieldOf(props: { entity: string; value: string; any?: boolean; onChange(field: string): void }) {
  const t = useT();
  const entity = useHost((s) => s.entities[props.entity]);
  const fields = stateFields(entity);
  if (props.value && !fields.includes(props.value)) fields.push(props.value);
  const value = entity?.state?.value ?? {};
  return (
    <Field label={t("auto.field")}>
      <select value={props.value} onChange={(e) => props.onChange(e.target.value)} disabled={!props.entity}>
        <option value="">{props.any ? t("auto.anyField") : "—"}</option>
        {fields.map((f) => (
          <option key={f} value={f}>
            {f in value ? `${f} (${String(value[f])})` : f}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Minutes, kept as typed so a "-" can start a negative one; shown clamped on blur. */
function OffsetInput(props: { minutes: number; onChange(minutes: number): void }) {
  const [text, setText] = useState(String(props.minutes));
  const [sent, setSent] = useState(props.minutes);
  // A change from elsewhere (an item above removed): show it.
  if (props.minutes !== sent) {
    setSent(props.minutes);
    setText(String(props.minutes));
  }
  return (
    <input
      type="text"
      inputMode="numeric"
      value={text}
      onBlur={() => setText(String(props.minutes))}
      onChange={(e) => {
        const minutes = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, Math.round(Number(e.target.value) || 0)));
        setText(e.target.value);
        setSent(minutes);
        props.onChange(minutes);
      }}
    />
  );
}

/** true, false, a number or text, kept as typed until it parses (so "4." can become 4.5). */
function ScalarInput(props: { value: Scalar | null; label?: string; placeholder?: string; onChange(v: Scalar | null): void }) {
  const [text, setText] = useState(showScalar(props.value));
  const [sent, setSent] = useState(showScalar(props.value));
  // A change from elsewhere (an item above removed): show it. Null and "" both read as empty.
  if (showScalar(props.value) !== sent) {
    setSent(showScalar(props.value));
    setText(showScalar(props.value));
  }
  return (
    <input
      type="text"
      aria-label={props.label}
      value={text}
      placeholder={props.placeholder}
      spellCheck={false}
      autoCapitalize="off"
      onChange={(e) => {
        const value = parseScalar(e.target.value);
        setText(e.target.value);
        setSent(showScalar(value));
        props.onChange(value);
      }}
    />
  );
}
