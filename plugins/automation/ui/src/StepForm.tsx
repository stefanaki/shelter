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
import {
  actionName,
  isDelay,
  connectionsOf,
  isGoneEntity,
  targetName,
  type Step,
} from "./automations";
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

export function StepDialog(props: {
  operations: StepOperation[];
  step: Step | null;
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
        ? named(
            operation.form,
            stored,
            entities,
            connectionsOf(entities, props.operations),
            t("auto.unknownDevice"),
          )
        : opId
          ? NO_ARGS
          : null,
    [operation, opId, stored, entities, t],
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
                      {actionName(a, props.operations)}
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
                        {targetName(id, opId, props.operations, entities, t)}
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

/** The arguments' form with each entity choice named, and a stored choice that is gone for
 * now (an entity of a stopped connection) kept, so an untouched step saves as it was. */
function named(
  form: FormSpec,
  stored: Stored,
  entities: Readonly<Record<string, Entity>>,
  connections: ReadonlySet<string>,
  unknown: string,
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
        ? [
            {
              value: keep,
              // An entity gone for now says so; any other choice is its value.
              label:
                typeof keep === "string" && isGoneEntity(keep, connections)
                  ? unknown
                  : String(keep),
            },
          ]
        : [];
    const options = [...gone, ...node.options].map((o) =>
      typeof o.value === "string" && entities[o.value]
        ? { ...o, label: entities[o.value]!.name }
        : o,
    );
    return { ...slot, node: { ...node, options } };
  });
  return { ...form, root: { ...form.root, fields } };
}
