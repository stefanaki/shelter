// A button that is only an icon: it names itself through a tooltip and aria-label (U11).
// Other button attributes pass through, so a Radix trigger (`asChild`) can wrap it.
import type { Icon as IconType } from "@phosphor-icons/react";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "../../lib/utils";
import { Button, type ButtonProps } from "../ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/tooltip";
import { useRepeat } from "./repeat";

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> {
  icon: IconType;
  /** What it does: the tooltip and the accessible name. */
  label: string;
  variant?: ButtonProps["variant"];
  size?: "sm" | "default" | "lg";
  /** Pressed state, for toggles (mute, shuffle). */
  pressed?: boolean;
  /** norigin's key, to move the TV's focus here. */
  focusKey?: string;
  /** Keep clicking while held down (touch or mouse), as a remote's volume key does. A
   * repeated click gets the pointerdown event. */
  repeat?: boolean;
}

const SIZE = { sm: "h-8 w-8", default: "h-9 w-9", lg: "h-12 w-12 [&_svg]:h-6 [&_svg]:w-6" } as const;

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, variant = "ghost", size = "default", pressed, focusKey, repeat, className, onClick, ...rest },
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
            focusKey={focusKey}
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
            onLostPointerCapture={both(rest.onLostPointerCapture, held.onLostPointerCapture)}
            onContextMenu={both(rest.onContextMenu, held.onContextMenu)}
          >
            <Icon aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
});

/** Both handlers, the caller's first. */
function both<E>(first?: (event: E) => void, second?: (event: E) => void) {
  if (!first || !second) return first ?? second;
  return (event: E) => {
    first(event);
    second(event);
  };
}
