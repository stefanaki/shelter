// AI Elements' Suggestion, ported to Tailwind 3 (docs/ui.md §3, §9): starters for an empty
// conversation. They wrap instead of scrolling sideways (docs/ui.md §5).
import { cn } from "@shelter/sdk/lib/utils";
import { Button } from "@shelter/sdk/ui/button";
import type { ComponentProps } from "react";

export function Suggestions({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-wrap items-center justify-center gap-2", className)} {...props} />;
}

export function Suggestion({ suggestion, onPick }: { suggestion: string; onPick(suggestion: string): void }) {
  return (
    <Button type="button" variant="outline" size="sm" className="rounded-full px-4" onClick={() => onPick(suggestion)}>
      {suggestion}
    </Button>
  );
}
