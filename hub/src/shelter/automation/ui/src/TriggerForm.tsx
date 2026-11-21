// The form for one trigger or one condition, and the pickers they share.
import {
  Choices,
  Grid,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Text,
  useHost,
  useLocale,
} from "@shelter/sdk";
import { useId, useMemo } from "react";
import { DAYS, type Condition, type Trigger } from "./automations";
import { dayName } from "./describe";
import { useT } from "./i18n";
import { Labelled, NumberInput, ScalarInput } from "./inputs";
import { crossing, crossingOf, lineOf, statePaths, type Crossing } from "./triggers";
import type { Day } from "./types.gen";

const OPS = ["is", "is_not", "above", "below"] as const;
const CROSSINGS: Crossing[] = ["changes", "above", "below"];
const MAX_OFFSET = 240;

export function TriggerForm({ trigger: tr, onChange }: { trigger: Trigger; onChange(t: Trigger): void }) {
  const t = useT();
  switch (tr.kind) {
    case "time":
      return (
        <Stack gap={4}>
          <Labelled label={t("auto.at")}>
            {(id) => <Input id={id} type="time" value={tr.at} onChange={(e) => e.target.value && onChange({ ...tr, at: e.target.value })} />}
          </Labelled>
          <DaysPicker days={tr.days} onChange={(days) => onChange({ ...tr, days })} />
        </Stack>
      );
    case "sun":
      return (
        <Stack gap={4}>
          <Choices
            label={t("auto.kind.sun")}
            choices={(["sunrise", "sunset"] as const).map((e) => ({ id: e, label: t(`auto.${e}`) }))}
            selected={tr.event}
            onSelect={(e) => onChange({ ...tr, event: e as typeof tr.event })}
          />
          <Labelled label={t("auto.offset")}>
            {(id) => (
              <NumberInput
                id={id}
                value={tr.offset ?? 0}
                integer
                min={-MAX_OFFSET}
                max={MAX_OFFSET}
                onChange={(offset) => onChange({ ...tr, offset })}
              />
            )}
          </Labelled>
          <DaysPicker days={tr.days} onChange={(days) => onChange({ ...tr, days })} />
        </Stack>
      );
    case "state": {
      const how = crossingOf(tr);
      return (
        <Stack gap={4}>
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
            <Labelled label={t("auto.cross")}>
              {(id) => (
                <Select value={how} onValueChange={(c) => onChange(crossing(tr, c as Crossing))}>
                  <SelectTrigger id={id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CROSSINGS.map((c) => (
                      <SelectItem key={c} value={c}>
                        {t(`auto.cross.${c}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Labelled>
          )}
          {tr.field && how === "changes" && (
            <Stack gap={1.5}>
              <Grid columns={2} gap={3}>
                <Labelled label={t("auto.from")}>
                  {(id) => <ScalarInput id={id} value={tr.was ?? null} onChange={(was) => onChange({ ...tr, was })} />}
                </Labelled>
                <Labelled label={t("auto.to")}>
                  {(id) => <ScalarInput id={id} value={tr.to ?? null} onChange={(to) => onChange({ ...tr, to })} />}
                </Labelled>
              </Grid>
              <Text role="muted">{t("auto.valueHint")}</Text>
            </Stack>
          )}
          {tr.field && how !== "changes" && (
            <Labelled label={t("auto.line")}>
              {(id) => (
                <NumberInput
                  id={id}
                  value={lineOf(tr)}
                  onChange={(n) => onChange(how === "above" ? { ...tr, above: n } : { ...tr, below: n })}
                />
              )}
            </Labelled>
          )}
        </Stack>
      );
    }
  }
}

export function ConditionForm({ condition: c, onChange }: { condition: Condition; onChange(c: Condition): void }) {
  const t = useT();
  switch (c.kind) {
    case "state":
      return (
        <Stack gap={4}>
          <EntityField value={c.entity} onChange={(entity) => onChange({ ...c, entity, field: "" })} />
          <FieldOf entity={c.entity} value={c.field} onChange={(field) => onChange({ ...c, field })} />
          <Grid columns={2} gap={3}>
            <Labelled label={t("auto.compare")}>
              {(id) => (
                <Select value={c.op ?? "is"} onValueChange={(op) => onChange({ ...c, op: op as (typeof OPS)[number] })}>
                  <SelectTrigger id={id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {OPS.map((op) => (
                      <SelectItem key={op} value={op}>
                        {t(`auto.op.${op}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Labelled>
            <Labelled label={t("auto.value")}>
              {(id) => (
                <ScalarInput id={id} value={c.value} placeholder={t("auto.valueHint")} onChange={(v) => onChange({ ...c, value: v ?? "" })} />
              )}
            </Labelled>
          </Grid>
        </Stack>
      );
    case "time":
      return (
        <Stack gap={4}>
          <Grid columns={2} gap={3}>
            <Labelled label={t("auto.after")}>
              {(id) => <Input id={id} type="time" value={c.after ?? ""} onChange={(e) => onChange({ ...c, after: e.target.value || null })} />}
            </Labelled>
            <Labelled label={t("auto.before")}>
              {(id) => <Input id={id} type="time" value={c.before ?? ""} onChange={(e) => onChange({ ...c, before: e.target.value || null })} />}
            </Labelled>
          </Grid>
          <DaysPicker days={c.days} onChange={(days) => onChange({ ...c, days })} />
        </Stack>
      );
    case "sun":
      return (
        <Choices
          label={t("auto.cond.sun")}
          choices={[
            { id: "up", label: t("auto.sunUp") },
            { id: "down", label: t("auto.sunDown") },
          ]}
          selected={c.sun}
          onSelect={(sun) => onChange({ ...c, sun: sun as typeof c.sun })}
        />
      );
  }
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
    <Stack gap={1.5}>
      <Label>{t("auto.days")}</Label>
      <Choices
        label={t("auto.days")}
        multiple
        choices={DAYS.map((d) => ({ id: d, label: dayName(d, locale, "narrow"), name: dayName(d, locale, "long") }))}
        selected={DAYS.filter((d) => on.has(d))}
        onSelect={(d) => toggle(d as Day)}
      />
    </Stack>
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
    <Labelled label={t("auto.entity")}>
      {(id) => (
        <Select value={props.value} onValueChange={props.onChange}>
          <SelectTrigger id={id}>
            <SelectValue placeholder={t("auto.pickEntity")} />
          </SelectTrigger>
          <SelectContent>
            {missing && <SelectItem value={props.value}>{props.value}</SelectItem>}
            {options.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.name} ({e.id})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Labelled>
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
    <Labelled label={t("auto.field")} hint={t("auto.fieldHint")}>
      {(id) => (
        <>
          <Input
            id={id}
            type="text"
            list={list}
            value={props.value}
            placeholder={props.any ? t("auto.anyField") : undefined}
            disabled={!props.entity}
            spellCheck={false}
            autoCapitalize="off"
            onChange={(e) => props.onChange(e.target.value.trim())}
          />
          {/* Browsers show the path beside its label: the label is what is there now. */}
          <datalist id={list}>
            {paths.map(([path, value]) => (
              <option key={path} value={path} label={String(value)} />
            ))}
          </datalist>
        </>
      )}
    </Labelled>
  );
}
