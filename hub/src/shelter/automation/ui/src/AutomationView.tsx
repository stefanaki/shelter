// One automation or scene: when it runs and its steps to change, run it now, switch it,
// delete it, and its runs; and `NewScene` and `NewAutomation`, the same frame for a new one.
import { ArrowLeft } from "lucide-react";
import { isLive, Pressable, Switch, useAction, useEntity, useHost, useLocale, useNow, usePageRoute } from "@shelter/sdk";
import { useState, type ReactNode } from "react";
import { isScene, localId, status, stepCount, valueOf } from "./automations";
import { useDescription } from "./describe";
import { useDraft, type DraftState, type NewKind } from "./draft";
import { useT } from "./i18n";
import { Runs } from "./Runs";
import { StepsEditor } from "./StepsEditor";
import { WhenEditor } from "./WhenEditor";
import css from "./automations.module.css";

export function AutomationView({ id }: { id: string }) {
  const t = useT();
  const locale = useLocale();
  const route = usePageRoute();
  const call = useAction();
  const entity = useEntity(id);
  const v = valueOf(entity);
  const editing = useDraft({ existing: id, version: `${entity?.name ?? ""} ${v?.summary ?? ""}` });
  const described = useDescription(editing.saved);
  useNow(60_000);
  if (!entity || !v) return <NotFound />;
  const scene = isScene(entity);
  const on = v.enabled !== false;

  const remove = async () => {
    if (!window.confirm(t("auto.deleteConfirm", { name: entity.name }))) return;
    try {
      await call("automation.delete", { automation: id }, undefined, true);
      route.navigate([]);
    } catch {
      // the shell has shown why
    }
  };

  return (
    <Frame
      title={entity.name}
      head={
        !scene && (
          <Switch
            checked={on}
            aria-label={t("auto.enabled")}
            onCheckedChange={() =>
              void call(
                "automation.enable",
                { automation: id, enabled: !on },
                { entityId: id, patch: { enabled: !on } },
              ).catch(() => undefined)
            }
          />
        )
      }
      intro={
        <>
          {!scene && (described ?? v.summary) && <p className={css.summary}>{described ?? v.summary}</p>}
          <p className="muted small">
            {stepCount(v.steps ?? 0, t)} · {status(v, locale, t)}
          </p>
        </>
      }
      editing={editing}
      onSaved={() => undefined}
      actions={
        <>
          <Pressable
            className="button"
            disabled={!!v.running || !isLive(entity) || editing.dirty}
            onPress={() => void call("automation.run", { automation: id }).catch(() => undefined)}
          >
            {t("auto.runNow")}
          </Pressable>
          <Pressable className="button danger" onPress={() => void remove()}>
            {t("auto.delete")}
          </Pressable>
        </>
      }
    >
      {editing.dirty && <p className="muted small">{t("auto.saveFirst")}</p>}
      <Runs automation={id} lastRun={v.last_run ?? null} />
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

/** The name, when it runs and its steps to change and save, between a view's head and its own parts
 * (`actions` beside Save, `children` below). */
function Frame(props: {
  title: string;
  head?: ReactNode;
  intro?: ReactNode;
  editing: DraftState;
  /** Shows the triggers and conditions; a new scene has none. */
  when?: boolean;
  onSaved(saved: string): void;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const route = usePageRoute();
  const notify = useHost((s) => s.notify);
  const [busy, setBusy] = useState(false);
  const { draft, error, dirty, canSave, change } = props.editing;

  const save = async () => {
    setBusy(true);
    try {
      const saved = await props.editing.save();
      notify(t("auto.saved"));
      props.onSaved(saved);
    } catch {
      // the shell has shown why
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`settings ${css.view}`}>
      <p>
        <a href={route.href([])}>
          <ArrowLeft size="1em" aria-hidden /> {t("auto.back")}
        </a>
      </p>
      <div className={css.head}>
        <h1 className={css.grow}>{props.title}</h1>
        {props.head}
      </div>
      {props.intro}
      {error !== null && <p className="muted">{error}</p>}
      {draft && (
        <>
          <label className="setup-field">
            <span className="setup-label">{t("auto.name")}</span>
            <input
              type="text"
              value={draft.name}
              maxLength={60}
              placeholder={t("auto.namePlaceholder")}
              onChange={(e) => change({ name: e.target.value })}
            />
          </label>
          {props.when !== false && <WhenEditor triggers={draft.triggers} conditions={draft.conditions} onChange={change} />}
          <StepsEditor steps={draft.steps} onChange={(steps) => change({ steps })} />
        </>
      )}
      <div className={`actions wrap ${css.actions}`}>
        <Pressable className="button primary" disabled={busy || !canSave || !dirty} onPress={() => void save()}>
          {t("auto.save")}
        </Pressable>
        {props.actions}
      </div>
      {props.children}
    </section>
  );
}

function NotFound() {
  const t = useT();
  const route = usePageRoute();
  return (
    <section className="settings">
      <p className="muted">{t("auto.notFound")}</p>
      <p>
        <a href={route.href([])}>
          <ArrowLeft size="1em" aria-hidden /> {t("auto.back")}
        </a>
      </p>
    </section>
  );
}
