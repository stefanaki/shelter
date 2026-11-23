// The kinds, messages and definitions of the form being drawn, for its fields and widgets;
// and the field a failed save points at.
import { createContext, useContext } from "react";
import type { KindContext } from "./draft";

const Forms = createContext<KindContext | null>(null);

export const FormsProvider = Forms.Provider;

export function useForms(): KindContext {
  const ctx = useContext(Forms);
  if (!ctx) throw new Error("A form field is drawn outside SchemaForm");
  return ctx;
}

/** After the `count`th failed save, the first field with an error (its slot path): the group
 * that hides it opens, and it takes the focus once. */
export interface Reveal {
  count: number;
  target: string | null;
  /** The count whose target took the focus already; a field drawn again does not take it. */
  focused: { current: number };
  /** The hub's errors by their draft path. The browser cannot check what they say, so each
   * stays until its field, or one that holds it, is edited, or the form is saved again. */
  hub: Map<string, string>;
}

const Revealed = createContext<Reveal | null>(null);

export const RevealProvider = Revealed.Provider;

export function useReveal(): Reveal {
  const reveal = useContext(Revealed);
  if (!reveal) throw new Error("A form field is drawn outside SchemaForm");
  return reveal;
}

/** Whether the field at `path` is `target` or holds it. */
export const holds = (path: string, target: string | null) => target !== null && (target === path || target.startsWith(`${path}.`));
