// The dialog for one step: an operation and its arguments, as the form the hub compiled from
// the operation (the same form as a connection's settings), or a wait.
import {
  FormDialog,
  SchemaForm,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Text,
  useHost,
  useNestedScreen,
  type EntityOut,
  type FormSpec,
  type IssueOut,
  type JsonValue,
  type Slot,
  type Stored,
} from "@shelter/sdk";
import { useMemo, useState } from "react";
import { isDelay, type Step } from "./automations";
import { useT } from "./i18n";
import { Labelled } from "./inputs";
import type { Step as Call, StepOperation } from "./types.gen";

const MAX_DELAY = 600;
const NOTHING: Stored = {};
// The form of an operation that is gone for now: its stored arguments stay as they are.
const NO_ARGS: FormSpec = { root: { kind: "object", label: null, help: null, nullable: false, fields: [] }, defs: {} };

/** Changes `step`, or makes one like it (a wait, or a call when null). */
export function StepDialog(props: {
  operations: StepOperation[];
  step: Step | null;
  /** The hub's issues with the step's arguments, from a refused save. */
  issues?: IssueOut[];
  onDone(step: Step): void;
  onCancel(): void;
}) {
  const t = useT();
  const { step } = props;
  const wait = step !== null && isDelay(step) ? step : null;
  const call = step !== null && !isDelay(step) ? step : null;
  return (
    <FormDialog open onOpenChange={(open) => !open && props.onCancel()} title={t(wait ? "auto.waitTitle" : "auto.stepTitle")}>
      {wait ? (
        <WaitForm seconds={wait.delay} onDone={(delay) => props.onDone({ delay })} onCancel={props.onCancel} />
      ) : (
        <CallForm operations={props.operations} initial={call} issues={props.issues} onDone={props.onDone} onCancel={props.onCancel} />
      )}
    </FormDialog>
  );
}

function WaitForm(props: { seconds: number; onDone(seconds: number): void; onCancel(): void }) {
  const t = useT();
  const form = useMemo<FormSpec>(() => {
    const seconds: Slot = {
      name: "seconds",
      node: {
        kind: "number",
        integer: true,
        label: t("auto.seconds"),
        help: null,
        nullable: false,
        minimum: 1,
        maximum: MAX_DELAY,
        exclusive_minimum: null,
        exclusive_maximum: null,
        multiple_of: null,
        unit: null,
      },
      required: true,
      default: null,
      group: null,
      placeholder: null,
    };
    return { root: { kind: "object", label: null, help: null, nullable: false, fields: [seconds] }, defs: {} };
  }, [t]);
  const stored = useMemo(() => ({ seconds: props.seconds }), [props.seconds]);
  return (
    <SchemaForm form={form} stored={stored} submitLabel={t("auto.done")} onCancel={props.onCancel} onSubmit={(v) => props.onDone(v.seconds as number)} />
  );
}

/** Pick an operation, then fill in its arguments. Unset optional fields are left out. */
function CallForm(props: { operations: StepOperation[]; initial: Call | null; issues?: IssueOut[]; onDone(step: Call): void; onCancel(): void }) {
  const t = useT();
  const entities = useHost((s) => s.entities);
  const nested = useNestedScreen();
  const [opId, setOpId] = useState(props.initial?.op ?? "");
  const operation = props.operations.find((o) => o.id === opId);
  const initial = props.initial;
  const stored: Stored = initial?.op === opId ? (initial.args ?? NOTHING) : NOTHING;
  const form = useMemo(() => (operation ? named(operation.form, stored, entities) : opId ? NO_ARGS : null), [operation, opId, stored, entities]);
  const names = useMemo(() => new Set(form?.root.kind === "object" ? form.root.fields.map((f) => f.name) : []), [form]);
  // A stored argument the form lacks now stays (`connection` while one of two is stopped).
  const shown = useMemo(() => Object.fromEntries(Object.entries(stored).filter(([name]) => names.has(name))), [stored, names]);
  const kept = Object.entries(stored).filter((e): e is [string, JsonValue] => !names.has(e[0]) && e[1] !== undefined);
  // A stored step's operation may be gone for now (its connection stopped): keep it.
  const choices =
    initial && !props.operations.some((o) => o.id === initial.op)
      ? [initial.op, ...props.operations.map((o) => o.id)]
      : props.operations.map((o) => o.id);

  const action = (
    <Labelled label={t("auto.action")} hint={operation?.description}>
      {(id) => (
        <Select value={opId} onValueChange={setOpId}>
          <SelectTrigger id={id} className="w-full">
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
  );
  // Outside the form, which is drawn anew for each action, so the Select keeps the focus; it
  // belongs to the form's first screen.
  return (
    <Stack gap={4}>
      <div hidden={nested}>{action}</div>
      {form ? (
        <SchemaForm
          key={opId}
          form={form}
          stored={shown}
          issues={opId === initial?.op ? props.issues : undefined}
          submitLabel={t("auto.done")}
          onCancel={props.onCancel}
          onSubmit={(args) => props.onDone({ op: opId, args: { ...Object.fromEntries(kept), ...args } })}
        />
      ) : (
        <Text role="muted">{t("auto.pickActionHint")}</Text>
      )}
    </Stack>
  );
}

/** The arguments' form with each entity choice named, and a stored choice that is gone for
 * now (an entity of a stopped connection) kept, so an untouched step saves as it was. */
function named(form: FormSpec, stored: Stored, entities: Record<string, EntityOut>): FormSpec {
  if (form.root.kind !== "object") return form;
  const fields = form.root.fields.map((slot): Slot => {
    const node = slot.node;
    if (node.kind !== "choice") return slot;
    const keep = stored[slot.name];
    const values = node.options.map((o) => o.value);
    const gone = (typeof keep === "string" || typeof keep === "number" || typeof keep === "boolean") && !values.includes(keep) ? [{ value: keep, label: String(keep) }] : [];
    const options = [...gone, ...node.options].map((o) => {
      const entity = typeof o.value === "string" ? entities[o.value] : undefined;
      return entity ? { ...o, label: `${entity.name} (${o.value})` } : o;
    });
    return { ...slot, node: { ...node, options } };
  });
  return { ...form, root: { ...form.root, fields } };
}
