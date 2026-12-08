import { cn } from "../../lib/utils";
import { ScrollArea } from "../ui/scroll-area";
import type { ComponentProps } from "react";

// Radix wraps the content in `display: table`, which lets long text widen it; block keeps
// the region's width.
const BLOCK = "[&>[data-radix-scroll-area-viewport]>div]:block!";

export function ScrollRegion({
  className,
  ...props
}: ComponentProps<typeof ScrollArea>) {
  return <ScrollArea className={cn("min-h-0", BLOCK, className)} {...props} />;
}
