// Focus on the TV: norigin spatial navigation (docs/ui.md §6). On touch screens navigation is
// paused, so these elements are never "focused" there and draw no ring.
import { useFocusable as noriginFocusable } from "@noriginmedia/norigin-spatial-navigation";
import { createContext, useContext, type Ref, type RefCallback } from "react";

/** Inside it nothing takes the remote's focus: a TV tile shows a card whose controls live
 * in its detail. */
export const FocusOffContext = createContext(false);

/** norigin's `useFocusable`, off inside a FocusOffContext. Every SDK component and plugin
 * uses this one. */
export function useFocusable<P = object, E = HTMLElement>(config: Parameters<typeof noriginFocusable<P>>[0] = {}) {
  const off = useContext(FocusOffContext);
  return noriginFocusable<P, E>(off ? { ...config, focusable: false } : config);
}

/** The one focus ring, for elements norigin focuses (`data-focused`) and keyboard focus. */
export const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background data-[focused=true]:outline-none data-[focused=true]:ring-2 data-[focused=true]:ring-ring data-[focused=true]:ring-offset-2 data-[focused=true]:ring-offset-background data-[focused=true]:scale-104";

/** On the TV, bring whatever the remote focuses into view. */
export const reveal = (layout: { node?: HTMLElement }) =>
  layout.node?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });

interface TvFocusOptions {
  disabled?: boolean;
  focusKey?: string;
  /** OK on the remote. Defaults to clicking the element. */
  onPress?(): void;
  onArrowPress?(direction: string): boolean;
}

/** Makes an element reachable with the remote. Spread `focusProps` on it. */
export function useTvFocus<T extends HTMLElement>(options: TvFocusOptions = {}) {
  const { ref, focused, focusKey, focusSelf } = useFocusable<object, T>({
    focusable: !options.disabled,
    focusKey: options.focusKey,
    onEnterPress: () => (options.onPress ? options.onPress() : ref.current?.click()),
    onArrowPress: options.onArrowPress ? (direction) => options.onArrowPress!(direction) : undefined,
    onFocus: reveal,
  });
  return { ref, focused, focusKey, focusSelf, focusProps: { "data-focused": focused || undefined } };
}

/** One ref for several owners (the caller's and the focus manager's). */
export function mergeRefs<T>(...refs: (Ref<T> | undefined)[]): RefCallback<T> {
  return (node) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(node);
      else if (ref) (ref as { current: T | null }).current = node;
    }
  };
}
