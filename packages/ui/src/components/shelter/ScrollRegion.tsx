// A vertical scroll region with shadcn's ScrollArea: a thin scrollbar on hover, not the
// browser's. Scrolling past its end moves on to the page.
import { cn } from "../../lib/utils";
import { ScrollArea } from "../ui/scroll-area";
import type { ComponentProps } from "react";

// Radix wraps the content in `display: table`, which lets long text widen it; block keeps
// the region's width (docs/ui.md §5).
const BLOCK = "[&>[data-radix-scroll-area-viewport]>div]:block!";

export function ScrollRegion({
  className,
  ...props
}: ComponentProps<typeof ScrollArea>) {
  return <ScrollArea className={cn("min-h-0", BLOCK, className)} {...props} />;
}
