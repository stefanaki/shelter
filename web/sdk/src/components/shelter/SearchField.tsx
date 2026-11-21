// A search box that reports what was typed when it is sent. On the TV, OK on it opens the
// on-screen keyboard, and while it is typed in the remote's keys belong to the field.
import { pause, resume } from "@noriginmedia/norigin-spatial-navigation";
import { useContext, useEffect, useMemo, useRef } from "react";
import { SurfaceContext } from "../../host";
import { cn } from "../../lib/utils";
import { Input } from "../ui/input";
import { FOCUS_RING, mergeRefs, useTvFocus } from "./focus";

export interface SearchFieldProps {
  /** The field's name and placeholder. */
  label: string;
  defaultValue?: string;
  /** The text, trimmed; never empty. */
  onSearch(text: string): void;
}

export function SearchField({ label, defaultValue, onSearch }: SearchFieldProps) {
  const tv = useContext(SurfaceContext) === "tv";
  const input = useRef<HTMLInputElement | null>(null);
  const focus = useTvFocus<HTMLInputElement>({ onPress: () => input.current?.focus() });
  const refs = useMemo(() => mergeRefs(input, focus.ref), [focus.ref]);
  // Removed while typed in (Back left its place), it hands the remote back.
  const paused = useRef(false);
  useEffect(
    () => () => {
      if (paused.current) resume();
    },
    [],
  );
  const send = () => {
    const text = input.current?.value.trim() ?? "";
    if (text) onSearch(text);
    if (tv) input.current?.blur();
  };
  return (
    <form
      role="search"
      className="flex min-w-0"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <Input
        ref={refs}
        {...focus.focusProps}
        type="search"
        aria-label={label}
        placeholder={label}
        defaultValue={defaultValue}
        enterKeyHint="search"
        className={cn("min-w-0", FOCUS_RING)}
        // Spatial navigation would act on the arrows and take OK away from the keyboard.
        onFocus={
          tv
            ? () => {
                paused.current = true;
                pause();
              }
            : undefined
        }
        onBlur={
          tv
            ? () => {
                paused.current = false;
                resume();
              }
            : undefined
        }
        onKeyDown={(e) => {
          // The field sends on Enter itself: norigin's key listener would cancel the form's
          // submit, and once sending blurs the field it would press OK on what it focuses.
          if (e.key !== "Enter" && e.keyCode !== 13) return;
          e.preventDefault();
          e.stopPropagation();
          send();
        }}
      />
    </form>
  );
}
