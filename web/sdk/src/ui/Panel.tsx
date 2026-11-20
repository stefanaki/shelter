// A card for view components that aren't entities (charts, tables): a title, and focus
// so the TV remote can reach it and scroll it into view.
import { FocusContext } from "@noriginmedia/norigin-spatial-navigation";
import { useFocusable } from "../components/shelter/focus";
import type { ReactNode } from "react";
import { cx, reveal } from "./controls";

export function Panel({
  title,
  className,
  aside,
  children,
}: {
  title: string;
  className?: string;
  aside?: ReactNode; // e.g. "updating…" or an error, next to the title
  children: ReactNode;
}) {
  const { ref, focusKey, focused, hasFocusedChild } = useFocusable<object, HTMLElement>({
    trackChildren: true,
    onFocus: reveal,
  });
  return (
    <FocusContext.Provider value={focusKey}>
      <article
        ref={ref}
        className={cx("card", "view-panel", className, focused && "focused", hasFocusedChild && "has-focus")}
      >
        <header className="card-head">
          <div className="card-titles">
            <h3>{title}</h3>
            {aside && <p className="card-sub">{aside}</p>}
          </div>
        </header>
        <div className="card-body">{children}</div>
      </article>
    </FocusContext.Provider>
  );
}
