// AI Elements' PromptInput, ported to Tailwind 3 (docs/ui.md §3, §9): a form around a
// textarea that grows with its text, and a footer of tools and the send/stop button. Enter
// sends and Shift+Enter breaks the line. The textarea grows by script: `field-sizing` and
// `:has()` are past Chromium 87 (docs/ui.md §3).
import { cn } from "@shelter/sdk/lib/utils";
import { Textarea } from "@shelter/sdk/ui/textarea";
import { ArrowUp, Stop } from "@phosphor-icons/react";
import { IconButton } from "@shelter/sdk/shelter/IconButton";
import { forwardRef, useLayoutEffect, useRef, type ComponentProps, type KeyboardEvent } from "react";

export function PromptInput({ className, ...props }: ComponentProps<"form">) {
  return (
    <form
      className={cn(
        "flex w-full min-w-0 flex-col rounded-xl border border-input bg-card shadow-xs focus-within:ring-1 focus-within:ring-ring",
        className,
      )}
      {...props}
    />
  );
}

export const PromptInputTextarea = forwardRef<HTMLTextAreaElement, ComponentProps<"textarea">>(function PromptInputTextarea(
  { className, onKeyDown, value, ...props },
  outer,
) {
  const inner = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const submit = e.currentTarget.form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit && !submit.disabled) e.currentTarget.form?.requestSubmit();
  };
  return (
    <Textarea
      ref={(el) => {
        inner.current = el;
        if (typeof outer === "function") outer(el);
        else if (outer) outer.current = el;
      }}
      rows={1}
      value={value}
      onKeyDown={keyDown}
      className={cn(
        "max-h-48 min-h-0 resize-none rounded-none border-0 bg-transparent px-4 pt-3 shadow-none focus-visible:ring-0 dark:bg-transparent",
        className,
      )}
      {...props}
    />
  );
});

export function PromptInputFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex min-w-0 items-center justify-between gap-1 p-2", className)} {...props} />;
}

export function PromptInputTools({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex min-w-0 items-center gap-1", className)} {...props} />;
}

/** Send while idle; Stop while a request runs. */
export function PromptInputSubmit({
  running,
  disabled,
  sendLabel,
  stopLabel,
  onStop,
}: {
  running: boolean;
  disabled: boolean;
  sendLabel: string;
  stopLabel: string;
  onStop(): void;
}) {
  return running ? (
    <IconButton icon={Stop} label={stopLabel} variant="secondary" size="sm" className="rounded-full" onClick={onStop} />
  ) : (
    <IconButton icon={ArrowUp} label={sendLabel} variant="default" size="sm" type="submit" className="rounded-full" disabled={disabled} />
  );
}
