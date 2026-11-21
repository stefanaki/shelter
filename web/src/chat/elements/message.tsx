// AI Elements' Message, ported to Tailwind 3 (docs/ui.md §3, §9): the person's request on
// the right, the agent's answer at full width, and its actions as IconButtons that show on
// hover and focus.
import { IconButton, type IconButtonProps } from "@shelter/sdk/shelter/IconButton";
import { cn } from "@shelter/sdk/lib/utils";
import type { ComponentProps } from "react";

export type From = "user" | "assistant";

export function Message({ from, className, ...props }: ComponentProps<"div"> & { from: From }) {
  return (
    <div
      data-from={from}
      className={cn("group flex min-w-0 flex-col gap-2", from === "user" ? "ml-auto max-w-full items-end md:max-w-prose" : "w-full", className)}
      {...props}
    />
  );
}

export function MessageContent({ from, className, ...props }: ComponentProps<"div"> & { from: From }) {
  return (
    <div
      className={cn(
        "flex min-w-0 max-w-full flex-col gap-2 wrap-break-word text-sm",
        from === "user" ? "w-fit whitespace-pre-wrap rounded-lg bg-secondary px-4 py-3 text-secondary-foreground" : "w-full text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export function MessageActions({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("flex items-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100", className)}
      {...props}
    />
  );
}

export function MessageAction(props: Omit<IconButtonProps, "size" | "variant">) {
  return <IconButton size="sm" variant="ghost" {...props} />;
}
