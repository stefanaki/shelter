// One automation or scene: when it runs and its steps to change, run it now, switch it,
// delete it, and its runs; and `NewScene` and `NewAutomation`, the same frame for a new one.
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
  useAction,
} from "@shelter/sdk";
import { ArrowLeftIcon, PlayIcon, QuestionIcon, TrashIcon } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import { isScene, localId, status, stepCount, stepRefusal, valueOf, type StepRefusal } from "./automations";
import { EnableSwitch } from "./Cards";
import { useDescription } from "./describe";
import { useDraft, type DraftState, type NewKind } from "./draft";
import { useT } from "./i18n";
import { Labelled } from "./inputs";
import { Runs } from "./Runs";
import { StepsEditor } from "./StepsEditor";
import { WhenEditor } from "./WhenEditor";

export function AutomationView({ id }: { id: string }) {
  const t = useT();
  const locale = useLocale();
  const route = usePageRoute();
  const call = useAction();
  const entity = useEntity(id);
  const v = valueOf(entity);
  const editing = useDraft({ existing: id, version: `${entity?.name ?? ""} ${v?.summary ?? ""}` });
  const described = useDescription(editing.saved);
  const [deleting, setDeleting] = useState(false);
  useNow(60_000);
  if (!entity || !v) return <NotFound />;
  const scene = isScene(entity);

  return (
    <Frame
      title={entity.name}
      description={scene ? undefined : (described ?? v.summary)}
      meta={`${stepCount(v.steps ?? 0, t)} · ${status(v, locale, t)}`}
      head={
        <>
          <IconButton
            icon={PlayIcon}
            label={t("auto.runNow")}
            disabled={!!v.running || !isLive(entity) || editing.dirty}
            onClick={() => void call("automation.run", { automation: id }).catch(() => undefined)}
          />
          <IconButton icon={TrashIcon} label={t("auto.delete")} onClick={() => setDeleting(true)} />
          {!scene && <EnableSwitch id={id} on={v.enabled !== false} />}
        </>
      }
      editing={editing}
      onSaved={() => undefined}
      beside={editing.dirty && <Text role="muted">{t("auto.saveFirst")}</Text>}
    >
      <Runs automation={id} lastRun={v.last_run ?? null} />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t("auto.deleteConfirm", { name: entity.name })}
        description={t("auto.deleteText")}
        action="automation.delete"
        args={{ automation: id }}
        confirmText={t("auto.delete")}
        destructive
        onDone={() => route.navigate([])}
      />
    </Frame>
  );
}

export function NewScene() {
  return <New kind="scene" />;
}

export function NewAutomation() {
  return <New kind="automation" />;
}

function New({ kind }: { kind: NewKind }) {
  const t = useT();
  const route = usePageRoute();
  const editing = useDraft({ kind });
  const on = editing.draft?.enabled !== false;
  return (
    <Frame
      title={t(kind === "scene" ? "auto.newScene" : "auto.newAutomation")}
      head={
        kind === "automation" && (
          <Switch checked={on} aria-label={t("auto.enabled")} onCheckedChange={() => editing.change({ enabled: !on })} />
        )
      }
      editing={editing}
      when={kind === "automation"}
      onSaved={(saved) => route.navigate(["automation", localId(saved)])}
    />
  );
}

/** A way back, the title with its actions, then the name, when it runs and its steps to change
 * and save; `children` below. */
function Frame(props: {
  title: string;
  description?: string;
  meta?: string;
  head?: ReactNode;
  editing: DraftState;
  /** Shows the triggers and conditions; a new scene has none. */
  when?: boolean;
  onSaved(saved: string): void;
  /** Beside Save. */
  beside?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const notify = useHost((s) => s.notify);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<StepRefusal | null>(null);
  const { draft, error, dirty, canSave, change } = props.editing;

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
    <Stack gap={6} width="form">
      <Stack gap={2}>
        <Back />
        <PageHeader title={props.title} description={props.description} actions={props.head} />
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
          {props.when !== false && <WhenEditor triggers={draft.triggers} conditions={draft.conditions} onChange={change} />}
          <StepsEditor steps={draft.steps} refused={refused} onChange={(steps) => change({ steps })} />
          <Section>
            <Inline justify="end" gap={3} wrap>
              {props.beside}
              <Button disabled={busy || !canSave || !dirty} onClick={() => void save()}>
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

function Back() {
  const t = useT();
  const route = usePageRoute();
  return (
    <Inline>
      <Button asChild variant="ghost" size="sm">
        <a href={route.href([])}>
          <ArrowLeftIcon aria-hidden />
          {t("auto.back")}
        </a>
      </Button>
    </Inline>
  );
}

function NotFound() {
  const t = useT();
  return (
    <Stack gap={2}>
      <Back />
      <EmptyState icon={QuestionIcon} title={t("auto.notFound")} />
    </Stack>
  );
}
