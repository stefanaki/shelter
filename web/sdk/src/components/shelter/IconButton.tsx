// A button that is only an icon: it names itself through a tooltip and aria-label (U11).
// Other button attributes pass through, so a Radix trigger (`asChild`) can wrap it.
import type { LucideIcon } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "../../lib/utils";
import { Button, type ButtonProps } from "../ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/tooltip";

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> {
  icon: LucideIcon;
  /** What it does: the tooltip and the accessible name. */
  label: string;
  variant?: ButtonProps["variant"];
  size?: "sm" | "default" | "lg";
  /** Pressed state, for toggles (mute, shuffle). */
  pressed?: boolean;
  /** norigin's key, to move the TV's focus here. */
  focusKey?: string;
}

const SIZE = { sm: "h-8 w-8", default: "h-9 w-9", lg: "h-12 w-12 [&_svg]:h-6 [&_svg]:w-6" } as const;

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, variant = "ghost", size = "default", pressed, focusKey, className, ...rest },
  ref,
) {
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
            className={cn(SIZE[size], pressed && "bg-accent text-accent-foreground", className)}
            {...rest}
          >
            <Icon aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
});
