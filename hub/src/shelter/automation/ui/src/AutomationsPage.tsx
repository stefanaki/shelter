// The owners' Automations page: scenes (run them) and automations (switch them on and off),
// each opening its own view.
import {
  isLive,
  Pressable,
  Switch,
  useAction,
  useEntities,
  useLocale,
  useNow,
  usePageRoute,
  type EntityOut,
} from "@shelter/sdk";
import { isScene, localId, status, stepCount, valueOf } from "./automations";
import { useDescription } from "./describe";
import { useDefinition } from "./draft";
import { useT } from "./i18n";
import css from "./automations.module.css";

const SCENES = (e: EntityOut) => e.plugin === "automation" && isScene(e);
const AUTOMATIONS = (e: EntityOut) => e.plugin === "automation" && e.type === "automation" && !isScene(e);

export function AutomationsPage() {
  const t = useT();
  const locale = useLocale();
  const route = usePageRoute();
  const call = useAction();
  const scenes = useEntities(SCENES);
  const automations = useEntities(AUTOMATIONS);
  useNow(60_000);

  return (
    <section className="settings">
      <h1>{t("auto.title")}</h1>

      <h2>{t("auto.scenes")}</h2>
      {scenes.length === 0 && <p className="muted">{t("auto.noScenes")}</p>}
      <ul className="list">
        {scenes.map((e) => {
          const v = valueOf(e);
          return (
            <li key={e.id}>
              <a className={css.grow} href={route.href(["automation", localId(e.id)])}>
                {e.name}
                {v && (
                  <span className="muted small block">
                    {stepCount(v.steps ?? 0, t)} · {status(v, locale, t)}
                  </span>
                )}
              </a>
              <Pressable
                className="button"
                disabled={!v || !!v.running || !isLive(e)}
                onPress={() => void call("automation.run", { automation: e.id }).catch(() => undefined)}
              >
                {t("scene.run")}
              </Pressable>
            </li>
          );
        })}
      </ul>
      <p>
        <a className="button" href={route.href(["new"])}>
          {t("auto.newScene")}
        </a>
      </p>

      <h2>{t("auto.automations")}</h2>
      {automations.length === 0 && <p className="muted">{t("auto.noAutomations")}</p>}
      <ul className="list">
        {automations.map((e) => {
          const v = valueOf(e);
          const on = v?.enabled !== false;
          return (
            <li key={e.id}>
              <a className={css.grow} href={route.href(["automation", localId(e.id)])}>
                {e.name}
                {v && <Described id={e.id} summary={v.summary ?? null} />}
                {v && <span className="muted small block">{status(v, locale, t)}</span>}
              </a>
              {v && (
                <Switch
                  checked={on}
                  aria-label={t("auto.enabled")}
                  onCheckedChange={() =>
                    void call(
                      "automation.enable",
                      { automation: e.id, enabled: !on },
                      { entityId: e.id, patch: { enabled: !on } },
                    ).catch(() => undefined)
                  }
                />
              )}
            </li>
          );
        })}
      </ul>
      <p>
        <a className="button" href={route.href(["new", "automation"])}>
          {t("auto.newAutomation")}
        </a>
      </p>
    </section>
  );
}

/** When it runs, in the UI language from its definition; the hub's English summary until
 * that arrives (or if it cannot). A save changes the summary, so it loads again. */
function Described({ id, summary }: { id: string; summary: string | null }) {
  const { definition } = useDefinition(id, summary);
  const text = useDescription(definition) ?? summary;
  return text ? <span className="muted small block">{text}</span> : null;
}
