// A scene's card on home: its name, how its last run went, and Run. Guests run scenes too
// (the TV is a guest); owners make and change them on the Automations page.
import { CardShell, cx, isLive, Pressable, useAction, useLocale, useNow, type EntityOut } from "@shelter/sdk";
import { useState } from "react";
import { ago, stepCount, valueOf } from "./automations";
import { useT } from "./i18n";
import css from "./automations.module.css";

export function SceneCard({ entity }: { entity: EntityOut }) {
  const t = useT();
  const locale = useLocale();
  const call = useAction();
  const [sent, setSent] = useState(false); // until the hub says it is running
  useNow(60_000); // "ran 5 minutes ago" moves on
  const v = valueOf(entity);
  if (!v) return null;
  const running = !!v.running || sent;
  const failed = v.last_outcome === "partial" || v.last_outcome === "failed";

  const run = () => {
    setSent(true);
    void call("automation.run", { automation: entity.id })
      .catch(() => undefined)
      .finally(() => setSent(false));
  };

  const error = v.last_error ?? "";
  const subtitle = running
    ? t("scene.running")
    : failed
      ? error
        ? t(v.last_outcome === "partial" ? "scene.partial" : "scene.failed", { error })
        : t(v.last_outcome === "partial" ? "auto.outcome.partial" : "auto.outcome.failed")
      : v.last_run
          ? t("scene.ran", { when: ago(v.last_run, locale, t) })
          : stepCount(v.steps ?? 0, t);

  return (
    <CardShell
      entity={entity}
      className={cx(css.scene, running && "on", !running && failed && css.warn)}
      subtitle={subtitle}
      action={
        <Pressable className="button primary" disabled={running || !isLive(entity)} onPress={run}>
          {running ? "…" : t("scene.run")}
        </Pressable>
      }
    />
  );
}
