import {
  Button,
  CallFailed,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  Inline,
  Input,
  isLive,
  LoadingState,
  PageHeader,
  Section,
  Stack,
  Switch,
  Text,
  useEntity,
  useHost,
  useLocale,
  useNow,
  usePageRoute,
} from "@shelter/sdk";
import { PlayIcon, QuestionIcon, TrashIcon } from "@phosphor-icons/react";
import { useId, useState, type ReactNode } from "react";
import { EnableSwitch } from "./AutomationCard";
import {
  automation,
  isScene,
  localId,
  status,
  stepCount,
  stepRefusal,
  valueOf,
  type StepRefusal,
} from "./automations";
import { useDescription } from "./describe";
import { useDraft, type DraftState, type NewKind } from "./draft";
import { useT } from "./i18n";
import { Labelled } from "./inputs";
import { Runs } from "./Runs";
import { StepsEditor } from "./StepsEditor";
import { WhenEditor } from "./WhenEditor";

export function AutomationView({
  connection,
  id,
}: {
  connection: string;
  id: string;
}) {
  const t = useT();
  const locale = useLocale();
  const route = usePageRoute();
  const entity = useEntity(id);
  const v = valueOf(entity);
  const editing = useDraft({
    connection,
    existing: id,
    version: `${entity?.name ?? ""} ${v?.summary ?? ""}`,
  });
  const described = useDescription(editing.saved);
  const [deleting, setDeleting] = useState(false);
  useNow(60_000);
  if (!entity || !v) return <NotFound />;
  const scene = isScene(entity);

  return (
    <Frame
      connection={connection}
      title={entity.name}
      description={scene ? undefined : (described ?? v.summary)}
      meta={`${stepCount(v.steps ?? 0, t)} · ${status(v, locale, t)}`}
      head={
        <>
          <IconButton
            icon={PlayIcon}
            label={t("auto.runNow")}
            disabled={!!v.running || !isLive(entity) || editing.dirty}
            onClick={() =>
              void automation
                .call(id, "automation.automation.run", {})
                .catch(() => undefined)
            }
          />
          <IconButton
            icon={TrashIcon}
            label={t("auto.delete")}
            onClick={() => setDeleting(true)}
          />
          {!scene && <EnableSwitch id={id} on={v.enabled !== false} />}
        </>
      }
      editing={editing}
      onSaved={() => undefined}
      beside={editing.dirty && <Text role="muted">{t("auto.saveFirst")}</Text>}
    >
      <Runs id={id} lastRun={v.last_run ?? null} />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t("auto.deleteConfirm", { name: entity.name })}
        description={t("auto.deleteText")}
        operations={automation}
        target={id}
        op="automation.automation.delete"
        args={{}}
        confirmText={t("auto.delete")}
        destructive
        onDone={() => route.navigate([])}
      />
    </Frame>
  );
}

export function NewScene({ connection }: { connection: string }) {
  return <New connection={connection} kind="scene" />;
}

export function NewAutomation({ connection }: { connection: string }) {
  return <New connection={connection} kind="automation" />;
}

function New({ connection, kind }: { connection: string; kind: NewKind }) {
  const t = useT();
  const route = usePageRoute();
  const editing = useDraft({ connection, kind });
  const on = editing.draft?.enabled !== false;
  return (
    <Frame
      connection={connection}
      title={t(kind === "scene" ? "auto.newScene" : "auto.newAutomation")}
      head={
        kind === "automation" && (
          <Switch
            checked={on}
            aria-label={t("auto.enabled")}
            onCheckedChange={() => editing.change({ enabled: !on })}
          />
        )
      }
      editing={editing}
      when={kind === "automation"}
      onSaved={(saved) => route.navigate(["automation", localId(saved)])}
    />
  );
}

/** The title with a way back and its actions, then the name, when it runs and its steps to
 * change and save; `children` below. */
function Frame(props: {
  connection: string;
  title: string;
  description?: string;
  meta?: string;
  head?: ReactNode;
  editing: DraftState;
  when?: boolean;
  onSaved(saved: string): void;
  beside?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const notify = useHost((s) => s.notify);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<StepRefusal | null>(null);
  const { draft, error, dirty, canSave, missing, change } = props.editing;
  const why = useId();

  const save = async () => {
    setBusy(true);
    try {
      const saved = await props.editing.save();
      notify(t("auto.saved"));
      props.onSaved(saved);
    } catch (err) {
      // The shell has shown why; a step's bad argument also opens that step on its field.
      if (err instanceof CallFailed) setRefused(stepRefusal(err.issues));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap={6}>
      <Stack gap={2}>
        <PageHeader
          title={props.title}
          description={props.description}
          actions={props.head}
          back={[]}
        />
        {props.meta && <Text role="meta">{props.meta}</Text>}
      </Stack>
      {error !== null && <ErrorState message={error} />}
      {!draft && error === null && <LoadingState />}
      {draft && (
        <>
          <Labelled label={t("auto.name")}>
            {(id) => (
              <Input
                id={id}
                type="text"
                value={draft.name}
                maxLength={60}
                placeholder={t("auto.namePlaceholder")}
                onChange={(e) => change({ name: e.target.value })}
              />
            )}
          </Labelled>
          {props.when !== false && (
            <WhenEditor
              connection={props.connection}
              triggers={draft.triggers}
              conditions={draft.conditions}
              onChange={change}
            />
          )}
          <StepsEditor
            connection={props.connection}
            steps={draft.steps}
            refused={refused}
            onChange={(steps) => change({ steps })}
          />
          <Section>
            <Inline justify="end" gap={3} wrap>
              {props.beside}
              {missing.length > 0 && (
                <p id={why} className="text-sm text-muted-foreground">
                  {missing.map((m) => t(`auto.missing.${m}`)).join(" ")}
                </p>
              )}
              <Button
                disabled={busy || !canSave || !dirty}
                aria-describedby={missing.length > 0 ? why : undefined}
                onClick={() => void save()}
              >
                {t("auto.save")}
              </Button>
            </Inline>
          </Section>
        </>
      )}
      {props.children}
    </Stack>
  );
}

function NotFound() {
  const t = useT();
  const route = usePageRoute();
  return (
    <EmptyState
      icon={QuestionIcon}
      title={t("auto.notFound")}
      action={
        <Button variant="outline" onClick={() => route.back([])}>
          {t("auto.back")}
        </Button>
      }
    />
  );
}
