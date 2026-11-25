// AI Elements' Conversation (docs/ui.md §9), adapted: the content scrolls in a ScrollArea
// (docs/ui.md §5), whose viewport use-stick-to-bottom drives in place of its own scroll div.
// The download button goes: the chat has no `ai` messages to export. The empty state has no
// English defaults, since the shell translates every string, and its children follow the
// title in place of it, so the chat can add its starters and a way back. The scroll button
// names itself through a tooltip (docs/ui.md U11).
import { cn } from "@shelter/sdk/lib/utils";
import { Button } from "@shelter/sdk/ui/button";
import { ScrollArea } from "@shelter/sdk/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@shelter/sdk/ui/tooltip";
import { ArrowDownIcon } from "@phosphor-icons/react";
import type { ComponentProps, ReactNode } from "react";
import { useCallback } from "react";
import { StickToBottom, useStickToBottomContext } from "use-stick-to-bottom";

export type ConversationProps = ComponentProps<typeof StickToBottom>;

export const Conversation = ({ className, ...props }: ConversationProps) => (
  <StickToBottom
    className={cn("relative flex-1 overflow-y-hidden", className)}
    initial="smooth"
    resize="smooth"
    role="log"
    {...props}
  />
);

// Radix wraps the content in `display: table`, which lets long text widen it (docs/ui.md §5).
const BLOCK = "[&>[data-radix-scroll-area-viewport]>div]:block!";

export type ConversationContentProps = ComponentProps<"div">;

export const ConversationContent = ({
  className,
  ...props
}: ConversationContentProps) => {
  const { scrollRef, contentRef } = useStickToBottomContext();
  const root = useCallback(
    (el: HTMLDivElement | null) =>
      scrollRef(
        el?.querySelector<HTMLElement>("[data-radix-scroll-area-viewport]") ??
          null,
      ),
    [scrollRef],
  );
  return (
    <ScrollArea ref={root} className={cn("size-full", BLOCK)}>
      <div
        ref={contentRef}
        className={cn("flex flex-col gap-8 p-4", className)}
        {...props}
      />
    </ScrollArea>
  );
};

export type ConversationEmptyStateProps = Omit<
  ComponentProps<"div">,
  "title"
> & {
  title: string;
  description?: string;
  icon?: ReactNode;
};

export const ConversationEmptyState = ({
  className,
  title,
  description,
  icon,
  children,
  ...props
}: ConversationEmptyStateProps) => (
  <div
    className={cn(
      "flex size-full flex-col items-center justify-center gap-3 p-8 text-center",
      className,
    )}
    {...props}
  >
    {icon && <div className="text-muted-foreground">{icon}</div>}
    <div className="space-y-1">
      <h3 className="font-medium text-sm">{title}</h3>
      {description && (
        <p className="text-muted-foreground text-sm">{description}</p>
      )}
    </div>
    {children}
  </div>
);

export type ConversationScrollButtonProps = ComponentProps<typeof Button> & {
  label: string;
};

export const ConversationScrollButton = ({
  className,
  label,
  ...props
}: ConversationScrollButtonProps) => {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();

  const handleScrollToBottom = useCallback(() => {
    void scrollToBottom();
  }, [scrollToBottom]);

  return (
    !isAtBottom && (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              aria-label={label}
              className={cn(
                "absolute bottom-4 left-[50%] translate-x-[-50%] rounded-full dark:bg-background dark:hover:bg-muted",
                className,
              )}
              onClick={handleScrollToBottom}
              size="icon"
              type="button"
              variant="outline"
              {...props}
            >
              <ArrowDownIcon className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    )
  );
};
