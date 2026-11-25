// The dialog for one step: an operation, what it acts on and its arguments, as the form the hub
// compiled from the operation (the same form as a connection's settings), or a wait.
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
  type Entity,
  type FormSpec,
  type IssueOut,
  type Slot,
  type Stored,
} from "@shelter/sdk";
import { useMemo, useState } from "react";
import { isDelay, type Step } from "./automations";
import { useT } from "./i18n";
import { Labelled } from "./inputs";
import type { Call, StepOperation } from "./types.gen";

const MAX_DELAY = 600;
const NOTHING: Stored = {};
// The form of an operation that is gone for now: its stored arguments stay as they are.
const NO_ARGS: FormSpec = {
  root: {
    kind: "object",
    label: null,
    help: null,
    nullable: false,
    fields: [],
  },
  defs: {},
};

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
    <FormDialog
      open
      onOpenChange={(open) => !open && props.onCancel()}
      title={t(wait ? "auto.waitTitle" : "auto.stepTitle")}
    >
      {wait ? (
        <WaitForm
          seconds={wait.delay}
          onDone={(delay) => props.onDone({ delay })}
          onCancel={props.onCancel}
        />
      ) : (
        <CallForm
          operations={props.operations}
          initial={call}
          issues={props.issues}
          onDone={props.onDone}
          onCancel={props.onCancel}
        />
      )}
    </FormDialog>
  );
}

function WaitForm(props: {
  seconds: number;
  onDone(seconds: number): void;
  onCancel(): void;
}) {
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
    return {
      root: {
        kind: "object",
        label: null,
        help: null,
        nullable: false,
        fields: [seconds],
      },
      defs: {},
    };
  }, [t]);
  const stored = useMemo(() => ({ seconds: props.seconds }), [props.seconds]);
  return (
    <SchemaForm
      form={form}
      stored={stored}
      submitLabel={t("auto.done")}
      onCancel={props.onCancel}
      onSubmit={(v) => props.onDone(v.seconds as number)}
    />
  );
}

/** Pick an operation and what it acts on, then fill in its arguments. Unset optional fields
 * are left out. */
function CallForm(props: {
  operations: StepOperation[];
  initial: Call | null;
  issues?: IssueOut[];
  onDone(step: Call): void;
  onCancel(): void;
}) {
  const t = useT();
  const entities = useHost((s) => s.entities);
  const nested = useNestedScreen();
  const { initial } = props;
  const [opId, setOpId] = useState(initial?.op ?? "");
  const [target, setTarget] = useState(initial?.target ?? "");
  const [missing, setMissing] = useState(false);
  const operation = props.operations.find((o) => o.id === opId);
  const stored: Stored = initial?.op === opId ? initial.args : NOTHING;
  const form = useMemo(
    () =>
      operation
        ? named(operation.form, stored, entities)
        : opId
          ? NO_ARGS
          : null,
    [operation, opId, stored, entities],
  );
  // A stored step's operation, or its target, may be gone for now (its connection stopped):
  // keep it, so an untouched step saves as it was.
  const actions = props.operations.map((o) => o.id);
  if (initial && !actions.includes(initial.op)) actions.unshift(initial.op);
  const targets = operation ? [...operation.targets] : [];
  if (initial && initial.op === opId && !targets.includes(initial.target))
    targets.unshift(initial.target);

  const pickAction = (id: string) => {
    const next = props.operations.find((o) => o.id === id);
    setOpId(id);
    setMissing(false);
    if (initial?.op === id) setTarget(initial.target);
    else if (next?.targets.length === 1) setTarget(next.targets[0]!);
    else if (!next?.targets.includes(target)) setTarget("");
  };
  const submit = (args: Record<string, unknown>) => {
    if (!target) {
      setMissing(true);
      return;
    }
    props.onDone({ target, op: opId, args: operation ? args : stored });
  };

  // Outside the form, which is drawn anew for each action, so the Select keeps the focus; they
  // belong to the form's first screen.
  return (
    <Stack gap={4}>
      <div hidden={nested}>
        <Stack gap={4}>
          <Labelled label={t("auto.action")} hint={operation?.description}>
            {(id) => (
              <Select value={opId} onValueChange={pickAction}>
                <SelectTrigger id={id} className="w-full">
                  <SelectValue placeholder={t("auto.pickAction")} />
                </SelectTrigger>
                <SelectContent>
                  {actions.map((a) => (
                    <SelectItem key={a} value={a}>
                      {a}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Labelled>
          {opId && (
            <Labelled
              label={t("auto.target")}
              error={
                missing
                  ? t(targets.length ? "auto.pickTargetFirst" : "auto.noTarget")
                  : undefined
              }
            >
              {(id) => (
                <Select
                  value={target}
                  onValueChange={(next) => {
                    setTarget(next);
                    setMissing(false);
                  }}
                >
                  <SelectTrigger id={id} className="w-full">
                    <SelectValue placeholder={t("auto.pickTarget")} />
                  </SelectTrigger>
                  <SelectContent>
                    {targets.map((id) => (
                      <SelectItem key={id} value={id}>
                        {optionLabel(id, entities)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Labelled>
          )}
        </Stack>
      </div>
      {form ? (
        <SchemaForm
          key={opId}
          form={form}
          stored={operation ? stored : NOTHING}
          issues={opId === initial?.op ? props.issues : undefined}
          submitLabel={t("auto.done")}
          onCancel={props.onCancel}
          onSubmit={submit}
        />
      ) : (
        <Text role="muted">{t("auto.pickActionHint")}</Text>
      )}
    </Stack>
  );
}

/** "Desk lamp (tapo.desk)" for an entity; a connection's id as it is. */
const optionLabel = (
  id: string,
  entities: Readonly<Record<string, Entity>>,
) => {
  const entity = entities[id];
  return entity ? `${entity.name} (${id})` : id;
};

/** The arguments' form with each entity choice named, and a stored choice that is gone for
 * now (an entity of a stopped connection) kept, so an untouched step saves as it was. */
function named(
  form: FormSpec,
  stored: Stored,
  entities: Readonly<Record<string, Entity>>,
): FormSpec {
  if (form.root.kind !== "object") return form;
  const fields = form.root.fields.map((slot): Slot => {
    const node = slot.node;
    if (node.kind !== "choice") return slot;
    const keep = stored[slot.name];
    const values = node.options.map((o) => o.value);
    const gone =
      (typeof keep === "string" ||
        typeof keep === "number" ||
        typeof keep === "boolean") &&
      !values.includes(keep)
        ? [{ value: keep, label: String(keep) }]
        : [];
    const options = [...gone, ...node.options].map((o) =>
      typeof o.value === "string" && entities[o.value]
        ? { ...o, label: optionLabel(o.value, entities) }
        : o,
    );
    return { ...slot, node: { ...node, options } };
  });
  return { ...form, root: { ...form.root, fields } };
}
