// The frame every entity card is drawn in: name, status, availability, a main action.
import { FocusContext } from "@noriginmedia/norigin-spatial-navigation";
import { useFocusable } from "../components/shelter/focus";
import type { CSSProperties, ReactNode } from "react";
import type { EntityOut } from "../api.gen";
import { isLive } from "../hooks";
import { useSdkT } from "../i18n";
import { VideoView } from "../media/VideoView";
import { cx, reveal } from "./controls";

export interface CardShellProps {
  entity: EntityOut;
  className?: string;
  title?: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  accent?: string; // glow color, e.g. a light's color
  children?: ReactNode;
}

export function CardShell({ entity, className, title, subtitle, action, accent, children }: CardShellProps) {
  const t = useSdkT();
  // A card without controls (e.g. weather) is focused itself, so the remote can reach it.
  const { ref, focusKey, focused, hasFocusedChild } = useFocusable<object, HTMLElement>({
    trackChildren: true,
    saveLastFocusedChild: true,
    onFocus: reveal,
  });
  const live = isLive(entity);
  const status = entity.state?.status;
  const badge = live ? null : status === "restored" ? t("entity.stale") : t("entity.unavailable");
  return (
    <FocusContext.Provider value={focusKey}>
      <article
        ref={ref}
        className={cx(
          "card",
          className,
          !live && "unavailable",
          hasFocusedChild && "has-focus",
          focused && "focused",
        )}
        style={accent ? ({ "--glow": accent } as CSSProperties) : undefined}
        data-entity={entity.id}
      >
        <header className="card-head">
          <div className="card-titles">
            <h3>{title ?? entity.name}</h3>
            {(badge || subtitle) && <p className="card-sub">{badge ?? subtitle}</p>}
          </div>
          {action}
        </header>
        {children && <div className="card-body">{children}</div>}
      </article>
    </FocusContext.Provider>
  );
}

/** The card for an entity whose plugin has no UI (or whose UI failed): its name, whether
 * it's available, and its main value if it has an obvious one. A `video` entity shows its
 * live picture, so any plugin's stream plays without UI code. */
export function FallbackCard({ entity }: { entity: EntityOut }) {
  const t = useSdkT();
  if (entity.type === "video") {
    return (
      <CardShell entity={entity} className="fallback video">
        <VideoView entity={entity} />
      </CardShell>
    );
  }
  const value = mainValue(entity);
  const shown = typeof value === "boolean" ? t(value ? "value.on" : "value.off") : value;
  return <CardShell entity={entity} className="fallback" subtitle={shown} />;
}

export function mainValue(entity: EntityOut): string | boolean | null {
  const v = entity.state?.value;
  if (!v) return null;
  for (const key of ["value", "state", "status"]) {
    const x = v[key];
    if (typeof x === "string" || typeof x === "number") {
      const unit = typeof v.unit === "string" ? ` ${v.unit}` : "";
      return `${x}${unit}`;
    }
  }
  if (typeof v.on === "boolean") return v.on;
  return null;
}
