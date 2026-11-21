// AI Elements' Tool, ported to Tailwind 3 (docs/ui.md §3, §9): one muted line per tool call
// that expands to its arguments and result. A button with `aria-expanded` stands in for
// Radix Collapsible, which the SDK does not carry.
import { cn } from "@shelter/sdk/lib/utils";
import { Spinner } from "@shelter/sdk/ui/spinner";
import { CaretDown, Check, Minus, X } from "@phosphor-icons/react";
import { createContext, useContext, useId, useState, type ComponentProps, type ReactNode } from "react";
import type { StepStatus } from "@shelter/sdk";

interface Open {
  open: boolean;
  toggle(): void;
  id: string;
}

const OpenContext = createContext<Open | null>(null);

function useOpen(): Open {
  const open = useContext(OpenContext);
  if (!open) throw new Error("Tool parts must be inside a Tool");
  return open;
}

export function Tool({ status, className, ...props }: ComponentProps<"div"> & { status: StepStatus }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <OpenContext.Provider value={{ open, toggle: () => setOpen(!open), id }}>
      <div data-status={status} data-state={open ? "open" : "closed"} className={cn("group flex min-w-0 flex-col", className)} {...props} />
    </OpenContext.Provider>
  );
}

const MARK = { ok: Check, failed: X, denied: Minus } as const;

export function ToolHeader({ status, title }: { status: StepStatus; title: ReactNode }) {
  const { open, toggle, id } = useOpen();
  const Mark = status === "running" ? null : MARK[status];
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      onClick={toggle}
      className="flex min-w-0 items-start gap-2 rounded-md py-0.5 text-left text-sm text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        aria-hidden
        className="flex h-5 w-4 shrink-0 items-center justify-center group-data-[status=failed]:text-destructive group-data-[status=ok]:text-success"
      >
        {Mark ? <Mark className="h-3.5 w-3.5" /> : <Spinner className="h-3.5 w-3.5" />}
      </span>
      <span className="min-w-0 flex-1 wrap-break-word">{title}</span>
      <CaretDown aria-hidden className={cn("mt-0.5 h-4 w-4 shrink-0 transition-transform", open && "rotate-180")} />
    </button>
  );
}

export function ToolContent({ className, ...props }: ComponentProps<"div">) {
  const { open, id } = useOpen();
  if (!open) return null;
  return <div id={id} className={cn("flex min-w-0 flex-col gap-3 py-2 pl-6", className)} {...props} />;
}

/** A labelled block of JSON or text; it wraps, never scrolls sideways (docs/ui.md §9). */
export function ToolBlock({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</h4>
      <pre className="whitespace-pre-wrap wrap-break-word rounded-md bg-muted/50 p-3 font-mono text-xs text-foreground">{text}</pre>
    </div>
  );
}
