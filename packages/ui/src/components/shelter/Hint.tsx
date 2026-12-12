import { useState, type MouseEvent, type ReactNode } from "react";
import { cn, FOCUS_RING } from "../../lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";

/** `children` in a focusable trigger whose tooltip says `text`: on hover and the keyboard's
 * focus, and on a click or a tap too, since a phone has no hover and a click must never go
 * unanswered. */
export function Hint({
  text,
  className,
  children,
}: {
  text: string;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Radix closes the tooltip on a click of its trigger; this one opens it instead.
  const show = (event: MouseEvent) => {
    event.preventDefault();
    setOpen(true);
  };
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            onClick={show}
            className={cn("inline-flex items-center", FOCUS_RING, className)}
          >
            {children}
          </span>
        </TooltipTrigger>
        <TooltipContent>{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
