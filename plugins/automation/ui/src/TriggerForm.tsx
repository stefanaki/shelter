import {
  Button,
  Choices,
  Grid,
  IconButton,
  Inline,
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
  type Entity,
} from "@shelter/sdk";
import { PlusIcon, XIcon } from "@phosphor-icons/react";
import { useId, useMemo } from "react";
import {
  DAYS,
  isAutomation,
  type Condition,
  type Trigger,
} from "./automations";
import { dayName } from "./describe";
import { useT } from "./i18n";
import { Labelled, NumberInput, ScalarInput } from "./inputs";
import {
  crossing,
  crossingOf,
  eventPaths,
  lineOf,
  statePaths,
  type Crossing,
} from "./triggers";
import type { Day, EventTrigger, EventType, TypeEvents } from "./types.gen";

const OPS = ["is", "is_not", "above", "below"] as const;
const CROSSINGS: Crossing[] = ["changes", "above", "below"];
const MAX_OFFSET = 240;

export function TriggerForm({
  trigger: tr,
  events,
  onChange,
}: {
  trigger: Trigger;
  events: readonly TypeEvents[];
  onChange(t: Trigger): void;
}) {
  const t = useT();
  switch (tr.kind) {
    case "event":
      return <EventForm trigger={tr} events={events} onChange={onChange} />;
    case "time":
      return (
        <Stack gap={4}>
          <Labelled label={t("auto.at")}>
            {(id) => (
              <Input
                id={id}
                type="time"
                value={tr.at}
                onChange={(e) =>
                  e.target.value && onChange({ ...tr, at: e.target.value })
                }
              />
            )}
          </Labelled>
          <DaysPicker
            days={tr.days}
            onChange={(days) => onChange({ ...tr, days })}
          />
        </Stack>
      );
    case "sun":
      return (
        <Stack gap={4}>
          <Choices
            label={t("auto.kind.sun")}
            choices={(["sunrise", "sunset"] as const).map((e) => ({
              id: e,
              label: t(`auto.${e}`),
            }))}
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
          <DaysPicker
            days={tr.days}
            onChange={(days) => onChange({ ...tr, days })}
          />
        </Stack>
      );
    case "state": {
      const how = crossingOf(tr);
      return (
        <Stack gap={4}>
          <EntityField
            value={tr.entity}
            onChange={(entity) =>
              onChange({
                kind: "state",
                entity,
                field: null,
                was: null,
                to: null,
              })
            }
          />
          <FieldOf
            entity={tr.entity}
            value={tr.field ?? ""}
            any
            // Typed, so a change keeps was, to and the line: a reset would come at every key.
            onChange={(field) =>
              onChange(
                field
                  ? { ...tr, field }
                  : {
                      kind: "state",
                      entity: tr.entity,
                      field: null,
                      was: null,
                      to: null,
                    },
              )
            }
          />
          {tr.field && (
            <Labelled label={t("auto.cross")}>
              {(id) => (
                <Select
                  value={how}
                  onValueChange={(c) => onChange(crossing(tr, c as Crossing))}
                >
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
                  {(id) => (
                    <ScalarInput
                      id={id}
                      value={tr.was ?? null}
                      onChange={(was) => onChange({ ...tr, was })}
                    />
                  )}
                </Labelled>
                <Labelled label={t("auto.to")}>
                  {(id) => (
                    <ScalarInput
                      id={id}
                      value={tr.to ?? null}
                      onChange={(to) => onChange({ ...tr, to })}
                    />
                  )}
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
                  onChange={(n) =>
                    onChange(
                      how === "above"
                        ? { ...tr, above: n }
                        : { ...tr, below: n },
                    )
                  }
                />
              )}
            </Labelled>
          )}
        </Stack>
      );
    }
  }
}

export function ConditionForm({
  condition: c,
  onChange,
}: {
  condition: Condition;
  onChange(c: Condition): void;
}) {
  const t = useT();
  switch (c.kind) {
    case "state":
      return (
        <Stack gap={4}>
          <EntityField
            value={c.entity}
            onChange={(entity) => onChange({ ...c, entity, field: "" })}
          />
          <FieldOf
            entity={c.entity}
            value={c.field}
            onChange={(field) => onChange({ ...c, field })}
          />
          <Grid columns={2} gap={3}>
            <Labelled label={t("auto.compare")}>
              {(id) => (
                <Select
                  value={c.op ?? "is"}
                  onValueChange={(op) =>
                    onChange({ ...c, op: op as (typeof OPS)[number] })
                  }
                >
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
                <ScalarInput
                  id={id}
                  value={c.value}
                  placeholder={t("auto.valueHint")}
                  onChange={(v) => onChange({ ...c, value: v ?? "" })}
                />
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
              {(id) => (
                <Input
                  id={id}
                  type="time"
                  value={c.after ?? ""}
                  onChange={(e) =>
                    onChange({ ...c, after: e.target.value || null })
                  }
                />
              )}
            </Labelled>
            <Labelled label={t("auto.before")}>
              {(id) => (
                <Input
                  id={id}
                  type="time"
                  value={c.before ?? ""}
                  onChange={(e) =>
                    onChange({ ...c, before: e.target.value || null })
                  }
                />
              )}
            </Labelled>
          </Grid>
          <DaysPicker
            days={c.days}
            onChange={(days) => onChange({ ...c, days })}
          />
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

function DaysPicker(props: {
  days: Day[] | undefined;
  onChange(days: [Day, ...Day[]]): void;
}) {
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
        choices={DAYS.map((d) => ({
          id: d,
          label: dayName(d, locale, "narrow"),
          name: dayName(d, locale, "long"),
        }))}
        selected={DAYS.filter((d) => on.has(d))}
        onSelect={(d) => toggle(d as Day)}
      />
    </Stack>
  );
}

/** Anything with a state but scenes and automations, by name. A stored entity of a stopped
 * connection keeps its state, so it stays in the list. */
function EntityField(props: { value: string; onChange(id: string): void }) {
  const entities = useHost((s) => s.entities);
  const options = useMemo(
    () =>
      byName(
        Object.values(entities).filter((e) => !isAutomation(e) && e.state),
      ),
    [entities],
  );
  return (
    <EntitySelect
      value={props.value}
      options={options}
      onChange={props.onChange}
    />
  );
}

const byName = (entities: Entity[]) =>
  [...entities].sort((x, y) => x.name.localeCompare(y.name));

function EntitySelect(props: {
  value: string;
  options: Entity[];
  onChange(id: string): void;
}) {
  const t = useT();
  const { options } = props;
  const missing =
    props.value !== "" && !options.some((e) => e.id === props.value);
  return (
    <Labelled label={t("auto.entity")}>
      {(id) => (
        <Select value={props.value} onValueChange={props.onChange}>
          <SelectTrigger id={id}>
            <SelectValue placeholder={t("auto.pickEntity")} />
          </SelectTrigger>
          <SelectContent>
            {missing && (
              <SelectItem value={props.value}>
                {t("auto.unknownDevice")}
              </SelectItem>
            )}
            {options.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {entityOption(e, options)}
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
function FieldOf(props: {
  entity: string;
  value: string;
  any?: boolean;
  onChange(field: string): void;
}) {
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

/** An entity that emits events, one of its events, and the values its fields must have. A
 * stored entity or event that is gone for now stays. */
function EventForm({
  trigger: tr,
  events,
  onChange,
}: {
  trigger: EventTrigger;
  events: readonly TypeEvents[];
  onChange(t: Trigger): void;
}) {
  const t = useT();
  const entities = useHost((s) => s.entities);
  const emitting = useMemo(() => {
    const types = new Set(events.map((e) => e.type));
    return byName(
      Object.values(entities).filter((e) =>
        e.types.some((type) => types.has(type)),
      ),
    );
  }, [entities, events]);
  const entity = entities[tr.entity];
  const offered: EventType[] = entity
    ? events
        .filter((e) => entity.types.includes(e.type))
        .flatMap((e) => e.events)
    : [];
  const event = offered.find((e) => e.id === tr.event);
  const ids = offered.map((e) => e.id);
  if (tr.event && !ids.includes(tr.event)) ids.unshift(tr.event);
  return (
    <Stack gap={4}>
      <EntitySelect
        value={tr.entity}
        options={emitting}
        onChange={(id) =>
          onChange({ kind: "event", entity: id, event: "", match: {} })
        }
      />
      <Labelled label={t("auto.event")}>
        {(id) => (
          <Select
            value={tr.event}
            disabled={!tr.entity}
            onValueChange={(next) =>
              onChange({ ...tr, event: next, match: {} })
            }
          >
            <SelectTrigger id={id}>
              <SelectValue placeholder={t("auto.pickEvent")} />
            </SelectTrigger>
            <SelectContent>
              {ids.map((e) => (
                <SelectItem key={e} value={e}>
                  {e}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Labelled>
      {tr.event && (
        <Matches
          trigger={tr}
          paths={event ? eventPaths(event.schema) : []}
          onChange={onChange}
        />
      )}
    </Stack>
  );
}

function Matches({
  trigger: tr,
  paths,
  onChange,
}: {
  trigger: EventTrigger;
  paths: string[];
  onChange(t: Trigger): void;
}) {
  const t = useT();
  const match = tr.match ?? {};
  const rows = Object.entries(match);
  const unused = paths.filter((p) => !(p in match));
  // Rebuilt in order, so a row keeps its place when its field changes.
  const set = (at: number, path: string, value: string | number | boolean) =>
    onChange({
      ...tr,
      match: Object.fromEntries(
        rows.map((row, i) => (i === at ? [path, value] : row)),
      ),
    });
  return (
    <Stack gap={2}>
      <Label>{t("auto.match")}</Label>
      {rows.length === 0 && <Text role="muted">{t("auto.anyEvent")}</Text>}
      {rows.map(([path, value], i) => (
        <Inline key={i} gap={2} align="end">
          <Grid columns={2} gap={3} className="grow">
            <Labelled label={t("auto.field")}>
              {(id) => (
                <Select
                  value={path}
                  onValueChange={(next) => set(i, next, value ?? "")}
                >
                  <SelectTrigger id={id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[path, ...unused].map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Labelled>
            <Labelled label={t("auto.value")}>
              {(id) => (
                <ScalarInput
                  id={id}
                  value={value ?? null}
                  placeholder={t("auto.valueHint")}
                  onChange={(v) => set(i, path, v ?? "")}
                />
              )}
            </Labelled>
          </Grid>
          <IconButton
            icon={XIcon}
            label={t("auto.remove")}
            onClick={() =>
              onChange({
                ...tr,
                match: Object.fromEntries(rows.filter((_, j) => j !== i)),
              })
            }
          />
        </Inline>
      ))}
      {unused.length > 0 && (
        <Inline>
          <Button
            variant="outline"
            onClick={() =>
              onChange({ ...tr, match: { ...match, [unused[0]!]: "" } })
            }
          >
            <PlusIcon aria-hidden />
            {t("auto.addMatch")}
          </Button>
        </Inline>
      )}
    </Stack>
  );
}

/** An entity by its name; one that shares its name with another also by its kind
 * ("Kitchen (light)"). Never its id. */
function entityOption(e: Entity, all: readonly Entity[]): string {
  const twin = all.some((o) => o.id !== e.id && o.name === e.name);
  if (!twin) return e.name;
  const kind = e.types[0]?.split(".").at(-1)?.replaceAll("_", " ") ?? "";
  return kind ? `${e.name} (${kind})` : e.name;
}
