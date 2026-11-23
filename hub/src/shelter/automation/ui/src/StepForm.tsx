// The dialog for one step: an operation and its arguments, as a form read from the
// operation's JSON Schema (the same form as a connection's settings), or a wait.
import {
  JsonSchemaForm,
  ResponsiveDialog,
  schemaFields,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Text,
  useHost,
  type EntityOut,
  type JsonSchema,
  type JsonValue,
} from "@shelter/sdk";
import { useMemo, useState } from "react";
import { isDelay, type Step } from "./automations";
import { useT } from "./i18n";
import { Labelled } from "./inputs";
import type { Step as Call, StepOperation } from "./types.gen";

const MAX_DELAY = 600;
const NOTHING: Readonly<Record<string, JsonValue | undefined>> = {};

/** Changes `step`, or makes one like it (a wait, or a call when null). */
export function StepDialog(props: {
  operations: StepOperation[];
  step: Step | null;
  onDone(step: Step): void;
  onCancel(): void;
}) {
  const t = useT();
  const { step } = props;
  const wait = step !== null && isDelay(step) ? step : null;
  const call = step !== null && !isDelay(step) ? step : null;
  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && props.onCancel()} title={t(wait ? "auto.waitTitle" : "auto.stepTitle")}>
      {wait ? (
        <WaitForm seconds={wait.delay} onDone={(delay) => props.onDone({ delay })} onCancel={props.onCancel} />
      ) : (
        <CallForm operations={props.operations} initial={call} onDone={props.onDone} onCancel={props.onCancel} />
      )}
    </ResponsiveDialog>
  );
}

function WaitForm(props: { seconds: number; onDone(seconds: number): void; onCancel(): void }) {
  const t = useT();
  const schema = useMemo<JsonSchema>(
    () => ({
      type: "object",
      required: ["seconds"],
      properties: { seconds: { type: "integer", title: t("auto.seconds"), minimum: 1, maximum: MAX_DELAY } },
    }),
    [t],
  );
  return (
    <JsonSchemaForm
      schema={schema}
      stored={{ seconds: props.seconds }}
      submitLabel={t("auto.done")}
      onCancel={props.onCancel}
      onSubmit={(v) => props.onDone(v.seconds as number)}
    />
  );
}

/** Pick an operation, then fill in its arguments. Empty optional fields are left out. */
function CallForm(props: { operations: StepOperation[]; initial: Call | null; onDone(step: Call): void; onCancel(): void }) {
  const t = useT();
  const entities = useHost((s) => s.entities);
  const [opId, setOpId] = useState(props.initial?.op ?? "");
  const operation = props.operations.find((o) => o.id === opId);
  const initial = props.initial;
  const stored = initial?.op === opId ? (initial.args ?? NOTHING) : NOTHING;
  const schema = useMemo(() => argsSchema(operation?.args ?? {}, stored, entities), [operation, stored, entities]);
  // A stored step's operation may be gone for now (its connection stopped): keep it.
  const choices =
    initial && !props.operations.some((o) => o.id === initial.op)
      ? [initial.op, ...props.operations.map((o) => o.id)]
      : props.operations.map((o) => o.id);

  const done = (args: Record<string, JsonValue>) => {
    // A stored argument the schema lacks now stays (`connection` while one of two is stopped).
    const names = new Set(schemaFields(schema).map((f) => f.name));
    const kept = Object.entries(stored).filter(([name, v]) => !names.has(name) && v !== undefined);
    props.onDone({ op: opId, args: { ...Object.fromEntries(kept), ...args } });
  };

  return (
    <Stack gap={4}>
      <Labelled label={t("auto.action")} hint={operation?.description}>
        {(id) => (
          <Select value={opId} onValueChange={setOpId}>
            <SelectTrigger id={id}>
              <SelectValue placeholder={t("auto.pickAction")} />
            </SelectTrigger>
            <SelectContent>
              {choices.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Labelled>
      {opId ? (
        <JsonSchemaForm key={opId} schema={schema} stored={stored} submitLabel={t("auto.done")} onCancel={props.onCancel} onSubmit={done} />
      ) : (
        <Text role="muted">{t("auto.pickActionHint")}</Text>
      )}
    </Stack>
  );
}

type Prop = { readonly [key: string]: unknown };
const isProp = (v: unknown): v is Prop => typeof v === "object" && v !== null && !Array.isArray(v);

/** The operation's arguments with each entity choice named, and a stored choice that is gone
 * for now (an entity of a stopped connection) kept, so an untouched step saves as it was. */
function argsSchema(schema: JsonSchema, stored: Readonly<Record<string, unknown>>, entities: Record<string, EntityOut>): JsonSchema {
  const choices = (prop: Prop, keep: unknown): Prop => {
    if (Array.isArray(prop.anyOf)) return { ...prop, anyOf: prop.anyOf.map((v) => (isProp(v) ? choices(v, keep) : v)) };
    if (!Array.isArray(prop.enum) || !prop.enum.every((o) => typeof o === "string")) return prop;
    const options = (prop.enum as string[]).slice();
    if (typeof keep === "string" && !options.includes(keep)) options.unshift(keep);
    const named = options.flatMap((o) => (entities[o] ? [{ value: o, label: `${entities[o].name} (${o})` }] : []));
    return { ...prop, enum: options, suggestions: named };
  };
  const props = isProp(schema.properties) ? schema.properties : {};
  const properties = Object.fromEntries(Object.entries(props).map(([name, p]) => [name, isProp(p) ? choices(p, stored[name]) : p]));
  return { ...schema, properties };
}
