// One automation or scene: what it does, run it now, switch it, delete it, and its runs.
import { isLive, Pressable, Switch, useAction, useEntity, useLocale, useNow, usePageRoute } from "@shelter/sdk";
import { isScene, status, stepCount, valueOf } from "./automations";
import { useT } from "./i18n";
import { Runs } from "./Runs";
import css from "./automations.module.css";

export function AutomationView({ id }: { id: string }) {
  const t = useT();
  const locale = useLocale();
  const route = usePageRoute();
  const call = useAction();
  const entity = useEntity(id);
  useNow(60_000);
  const v = valueOf(entity);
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
    <section className={`settings ${css.view}`}>
      <p>
        <a href={route.href([])}>← {t("auto.back")}</a>
      </p>
      <div className={css.head}>
        <h1 className={css.grow}>{entity.name}</h1>
        {!scene && (
          <Switch
            on={on}
            label={t("auto.enabled")}
            onToggle={() =>
              void call(
                "automation.enable",
                { automation: id, enabled: !on },
                { entityId: id, patch: { enabled: !on } },
              ).catch(() => undefined)
            }
          />
        )}
      </div>
      {v.summary && <p className={css.summary}>{v.summary}</p>}
      <p className="muted small">
        {stepCount(v.steps ?? 0, t)} · {status(v, locale, t)}
      </p>
      <div className="actions wrap">
        <Pressable
          className="button primary"
          disabled={!!v.running || !isLive(entity)}
          onPress={() => void call("automation.run", { automation: id }).catch(() => undefined)}
        >
          {t("auto.runNow")}
        </Pressable>
        <Pressable className="button danger" onPress={() => void remove()}>
          {t("auto.delete")}
        </Pressable>
      </div>
      <Runs automation={id} lastRun={v.last_run ?? null} />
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
        <a href={route.href([])}>← {t("auto.back")}</a>
      </p>
    </section>
  );
}
