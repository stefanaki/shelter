// The kinds, messages and definitions of the form being drawn, for its fields and widgets;
// the field a failed save points at; and the screens of nested objects.
import { createContext, useContext } from "react";
import type { ListNode, ObjectNode } from "../wire.gen";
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
export const holds = (path: string, target: string | null) =>
  target !== null && (target === path || target.startsWith(`${path}.`));

/** A nested object's own screen. */
export interface Screen {
  /** The path of the slot that holds the object. */
  path: string;
  title: string;
  node: ObjectNode;
  /** The slots that hold this one, and the slot itself: an edit gives each of them a value. */
  ancestors: readonly string[];
  /** The object is this item of a list: its screen has a menu to move, copy or remove it. */
  item?: ScreenItem;
  /** Set as the screen shows. An item that moves keeps it, so its screen stays as it is. */
  key?: number;
}

export interface ScreenItem {
  /** The path of the list's slot. */
  list: string;
  node: ListNode;
  index: number;
  /** The list's label. */
  label: string;
}

export interface Screens {
  open(screen: Screen): void;
  /** Shows `screen` in place of the one on top, or goes back with null. A screen with the key of
   * the one on top (an item that moved) keeps its place; another starts at its top. */
  swap(screen: Screen | null): void;
  /** The slot whose screen closed last, until its row takes the focus. */
  closed: { current: string | null };
}

const ScreensContext = createContext<Screens | null>(null);

export const ScreensProvider = ScreensContext.Provider;

export function useScreens(): Screens {
  const screens = useContext(ScreensContext);
  if (!screens) throw new Error("A form field is drawn outside SchemaForm");
  return screens;
}
