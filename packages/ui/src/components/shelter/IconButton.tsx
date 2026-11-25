// A button that is only an icon: it names itself through a tooltip and aria-label (U11).
// Other button attributes pass through, so a Radix trigger (`asChild`) can wrap it.
import type { Icon as IconType } from "@phosphor-icons/react";
import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type FocusEvent,
} from "react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";
import { useRepeat } from "./repeat";

interface IconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "aria-label"
> {
  icon: IconType;
  /** What it does: the tooltip and the accessible name. */
  label: string;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: "sm" | "default" | "lg";
  /** Pressed state, for toggles (mute, shuffle). */
  pressed?: boolean;
  /** Keep clicking while held down (touch or mouse), as a remote's volume key does. A
   * repeated click gets the pointerdown event. */
  repeat?: boolean;
}

const SIZE = { sm: "size-8", default: "size-9", lg: "size-12" } as const;

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      icon: Icon,
      label,
      variant = "ghost",
      size = "default",
      pressed,
      repeat,
      className,
      onClick,
      ...rest
    },
    ref,
  ) {
    const held = useRepeat(onClick, !!repeat && !rest.disabled);
    return (
      <TooltipProvider delayDuration={300}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              ref={ref}
              type="button"
              variant={variant}
              size="icon"
              aria-label={label}
              aria-pressed={pressed}
              className={cn(
                SIZE[size],
                pressed && "bg-accent text-accent-foreground",
                // Held down, it must not select text; a double tap must not zoom.
                repeat && "touch-manipulation select-none",
                className,
              )}
              {...rest}
              onClick={held.onClick ?? onClick}
              // A Radix trigger around it may pass its own pointer handlers.
              onPointerDown={both(rest.onPointerDown, held.onPointerDown)}
              onPointerUp={both(rest.onPointerUp, held.onPointerUp)}
              onPointerCancel={both(rest.onPointerCancel, held.onPointerCancel)}
              onLostPointerCapture={both(
                rest.onLostPointerCapture,
                held.onLostPointerCapture,
              )}
              onContextMenu={both(rest.onContextMenu, held.onContextMenu)}
              onFocus={both(rest.onFocus, quietFocus)}
            >
              <Icon
                aria-hidden
                className={size === "lg" ? "size-6" : undefined}
              />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  },
);

/** A focus that follows a click shows no tooltip: a dialog that opens on its first button, or
 * gives the focus back on close, would cover itself or the page. A keyboard's focus shows it. */
function quietFocus(event: FocusEvent<HTMLButtonElement>) {
  if (!event.currentTarget.matches(":focus-visible")) event.preventDefault(); // Radix then keeps it shut
}

/** Both handlers, the caller's first. */
function both<E>(first?: (event: E) => void, second?: (event: E) => void) {
  if (!first || !second) return first ?? second;
  return (event: E) => {
    first(event);
    second(event);
  };
}
