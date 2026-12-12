import type { Icon as IconType } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { cn, FOCUS_RING } from "../../lib/utils";

/** What a value says: `default`, or a status (a count of what is wrong, in its tone). */
export type StatTone =
  "default" | "info" | "success" | "warning" | "destructive";

const TILE =
  "flex h-full w-full min-w-0 flex-col rounded-xl border bg-card px-4 py-3 text-left";

const TONE_TEXT: Record<StatTone, string> = {
  default: "",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

interface StatProps {
  /** Left out on a card, whose frame names it. */
  label?: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  hint?: ReactNode;
  /** A glyph before the label. */
  icon?: IconType;
  /** The value's and the glyph's colour. */
  tone?: StatTone;
  /** A tile of its own: one of a page's headline numbers. */
  card?: boolean;
  /** Makes the tile a toggle (a count that filters the list below it). */
  onPress?(): void;
  pressed?: boolean;
  "aria-label"?: string;
}

/** A labelled value: bare in a card's body, or a tile (`card`) among a page's numbers. One
 * look for every page's tiles. */
export function Stat({
  card,
  onPress,
  pressed,
  "aria-label": name,
  ...props
}: StatProps) {
  if (!card && !onPress) return <StatBody {...props} size="hero" />;
  if (!onPress)
    return (
      <div
        data-stat=""
        role={name ? "group" : undefined}
        aria-label={name}
        className={TILE}
      >
        <StatBody {...props} size="tile" />
      </div>
    );
  return (
    <button
      type="button"
      data-stat=""
      aria-label={name}
      aria-pressed={pressed ?? false}
      onClick={onPress}
      className={cn(
        TILE,
        "transition-colors hover:bg-accent/50 motion-reduce:transition-none",
        pressed && "border-ring bg-accent hover:bg-accent",
        FOCUS_RING,
      )}
    >
      <StatBody {...props} size="tile" />
    </button>
  );
}

function StatBody({
  label,
  value,
  unit,
  hint,
  icon: Glyph,
  tone = "default",
  size,
}: Omit<StatProps, "card" | "onPress" | "pressed" | "aria-label"> & {
  size: "hero" | "tile";
}) {
  return (
    <span className="flex min-w-0 flex-col gap-1">
      {label || Glyph ? (
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {Glyph ? (
            <Glyph
              aria-hidden
              className={cn("size-4 shrink-0", TONE_TEXT[tone])}
            />
          ) : null}
          {label ? <span className="truncate">{label}</span> : null}
        </span>
      ) : null}
      <span className="flex min-w-0 items-baseline gap-1">
        <span
          className={cn(
            "truncate font-semibold tabular-nums leading-none",
            size === "hero" ? "text-3xl" : "text-2xl",
            TONE_TEXT[tone],
          )}
        >
          {value}
        </span>
        {unit ? (
          <span className="text-sm text-muted-foreground">{unit}</span>
        ) : null}
      </span>
      {hint ? (
        <span className="truncate text-xs text-muted-foreground">{hint}</span>
      ) : null}
    </span>
  );
}
