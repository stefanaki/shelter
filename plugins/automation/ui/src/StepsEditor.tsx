// The steps of a scene or an automation: operation calls and waits, in order.
import {
  Button,
  ErrorState,
  IconButton,
  Inline,
  List,
  ListRow,
  Section,
  stepLabel,
  Text,
  useHost,
  type IssueOut,
} from "@shelter/sdk";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  PencilSimpleIcon,
  PlusIcon,
  TimerIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import {
  automation,
  isDelay,
  type Step,
  type StepRefusal,
} from "./automations";
import { useT } from "./i18n";
import { StepDialog } from "./StepForm";

const NEW_WAIT_S = 5;

/** The step whose dialog is open: one in the list (with the hub's issues when it refused it),
 * or a new one like `step`. */
type Editing =
  | { at: number; step: Step; issues?: IssueOut[] }
  | { at: "new"; step: Step | null }
  | null;

/** `refused`: a step the hub refused on save, whose dialog opens with its issues. */
export function StepsEditor(props: {
  connection: string;
  steps: Step[];
  refused: StepRefusal | null;
  onChange(steps: Step[]): void;
}) {
  const { steps, refused, onChange } = props;
  const t = useT();
  const entities = useHost((s) => s.entities);
  const offered = automation.useQuery(
    props.connection,
    "automation.operations",
    {},
  );
  const [editing, setEditing] = useState<Editing>(null);
  const [opened, setOpened] = useState<StepRefusal | null>(null);
  if (refused !== opened) {
    setOpened(refused);
    const step = refused ? steps[refused.at] : undefined;
    if (refused && step)
      setEditing({ at: refused.at, step, issues: refused.issues });
  }

  const move = (i: number, by: number) => {
    const next = [...steps];
    next.splice(i + by, 0, ...next.splice(i, 1));
    onChange(next);
  };
  const done = (step: Step) => {
    if (editing?.at === "new") onChange([...steps, step]);
    else if (editing)
      onChange(steps.map((s, j) => (j === editing.at ? step : s)));
    setEditing(null);
  };

  return (
    <Section title={t("auto.steps")}>
      {offered.error !== null && <ErrorState message={offered.error} />}
      {steps.length === 0 && <Text role="muted">{t("auto.noSteps")}</Text>}
      {steps.length > 0 && (
        <List label={t("auto.steps")}>
          {steps.map((s, i) => (
            <ListRow
              key={i}
              wrap
              title={`${i + 1}. ${isDelay(s) ? t("auto.wait", { seconds: s.delay }) : stepLabel(s, entities)}`}
              actions={
                <>
                  <IconButton
                    icon={PencilSimpleIcon}
                    size="sm"
                    label={t("auto.edit")}
                    onClick={() => setEditing({ at: i, step: s })}
                  />
                  <IconButton
                    icon={ArrowUpIcon}
                    size="sm"
                    label={t("auto.up")}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  />
                  <IconButton
                    icon={ArrowDownIcon}
                    size="sm"
                    label={t("auto.down")}
                    disabled={i === steps.length - 1}
                    onClick={() => move(i, 1)}
                  />
                  <IconButton
                    icon={XIcon}
                    size="sm"
                    label={t("auto.remove")}
                    onClick={() => onChange(steps.filter((_, j) => j !== i))}
                  />
                </>
              }
            />
          ))}
        </List>
      )}
      <Inline gap={2} wrap>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setEditing({ at: "new", step: null })}
        >
          <PlusIcon aria-hidden />
          {t("auto.addStep")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setEditing({ at: "new", step: { delay: NEW_WAIT_S } })}
        >
          <TimerIcon aria-hidden />
          {t("auto.addWait")}
        </Button>
      </Inline>
      {editing && (
        <StepDialog
          operations={offered.data ?? []}
          step={editing.step}
          issues={"issues" in editing ? editing.issues : undefined}
          onDone={done}
          onCancel={() => setEditing(null)}
        />
      )}
    </Section>
  );
}
