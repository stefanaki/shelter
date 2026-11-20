// Page layout: a page's title, and rows of cards that the TV remote moves through.
import { FocusContext } from "@noriginmedia/norigin-spatial-navigation";
import { useFocusable } from "../components/shelter/focus";
import type { ReactNode } from "react";

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="view-title">{children}</h1>;
}

/** Cards side by side (wrapping on the phone), with an optional heading. */
export function Row({ title, children }: { title?: string | null; children: ReactNode }) {
  const { ref, focusKey } = useFocusable<object, HTMLDivElement>({
    trackChildren: true,
    saveLastFocusedChild: true,
  });
  return (
    <FocusContext.Provider value={focusKey}>
      <div ref={ref} className="view-row">
        {title && <h2 className="view-row-title">{title}</h2>}
        <div className="view-row-items">{children}</div>
      </div>
    </FocusContext.Provider>
  );
}
