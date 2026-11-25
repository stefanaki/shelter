// When an automation runs: its triggers (any one fires it, D18) and the conditions that must
// hold. Without triggers it is a scene (D14), and conditions do not apply.
import {
  Button,
  IconButton,
  Inline,
  List,
  ListRow,
  Section,
  Text,
} from "@shelter/sdk";
import { PlusIcon, XIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { automation, type Condition, type Trigger } from "./automations";
import { useT } from "./i18n";
import { ConditionForm, TriggerForm } from "./TriggerForm";
import {
  CONDITION_KINDS,
  MAX_CONDITIONS,
  MAX_TRIGGERS,
  newCondition,
  newTrigger,
  TRIGGER_KINDS,
} from "./triggers";
import type { TypeEvents } from "./types.gen";

const NO_EVENTS: TypeEvents[] = [];

export function WhenEditor(props: {
  connection: string;
  triggers: Trigger[];
  conditions: Condition[];
  onChange(patch: { triggers?: Trigger[]; conditions?: Condition[] }): void;
}) {
  const t = useT();
  const { triggers, conditions, onChange } = props;
  const events =
    automation.useQuery(props.connection, "automation.events", {}).data ??
    NO_EVENTS;
  return (
    <>
      <Section title={t("auto.when")}>
        {triggers.length === 0 && (
          <Text role="muted">{t("auto.noTriggers")}</Text>
        )}
        <Items
          name={t("auto.when")}
          items={triggers}
          label={(tr) => t(`auto.kind.${tr.kind}`)}
          form={(tr, change) => (
            <TriggerForm trigger={tr} events={events} onChange={change} />
          )}
          onChange={(next) => onChange({ triggers: next })}
        />
        {triggers.length < MAX_TRIGGERS && (
          <Adders
            kinds={TRIGGER_KINDS.map((k) => ({
              id: k,
              label: t(`auto.kind.${k}`),
            }))}
            onAdd={(k) => onChange({ triggers: [...triggers, newTrigger(k)] })}
          />
        )}
      </Section>

      {triggers.length > 0 && (
        <Section title={t("auto.onlyIf")}>
          {conditions.length === 0 && (
            <Text role="muted">{t("auto.always")}</Text>
          )}
          <Items
            name={t("auto.onlyIf")}
            items={conditions}
            label={(c) => t(`auto.cond.${c.kind}`)}
            form={(c, change) => (
              <ConditionForm condition={c} onChange={change} />
            )}
            onChange={(next) => onChange({ conditions: next })}
          />
          {conditions.length < MAX_CONDITIONS && (
            <Adders
              kinds={CONDITION_KINDS.map((k) => ({
                id: k,
                label: t(`auto.cond.${k}`),
              }))}
              onAdd={(k) =>
                onChange({ conditions: [...conditions, newCondition(k)] })
              }
            />
          )}
        </Section>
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
  if (items.length === 0) return null;
  return (
    <List label={props.name}>
      {items.map((item, i) => (
        <ListRow
          key={i}
          title={props.label(item)}
          actions={
            <IconButton
              icon={XIcon}
              size="sm"
              label={t("auto.remove")}
              onClick={() => onChange(items.filter((_, j) => j !== i))}
            />
          }
        >
          {props.form(item, (next) =>
            onChange(items.map((x, j) => (j === i ? next : x))),
          )}
        </ListRow>
      ))}
    </List>
  );
}

/** A button for each kind of item to add. */
function Adders<K extends string>(props: {
  kinds: { id: K; label: string }[];
  onAdd(kind: K): void;
}) {
  return (
    <Inline gap={2} wrap>
      {props.kinds.map((k) => (
        <Button
          key={k.id}
          variant="outline"
          size="sm"
          onClick={() => props.onAdd(k.id)}
        >
          <PlusIcon aria-hidden />
          {k.label}
        </Button>
      ))}
    </Inline>
  );
}
