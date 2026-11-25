// AI Elements' Tool (docs/ui.md §9), adapted to the agent channel's `step` events: the header
// is one muted line with the step's mark in place of the bordered header and its badge, and
// arguments and result show as wrapped text in place of a highlighted CodeBlock. The header
// takes the one focus ring (docs/ui.md §4), and the blocks take their labels from the caller,
// since the shell translates every string.
import { FOCUS_RING } from "@shelter/sdk";
import { cn } from "@shelter/sdk/lib/utils";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@shelter/sdk/ui/collapsible";
import {
  CaretDownIcon,
  CheckCircleIcon,
  ClockIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import type { ComponentProps, ReactNode } from "react";
import type { StepStatus } from "../../core/agent.gen";

export type ToolProps = ComponentProps<typeof Collapsible>;

export const Tool = ({ className, ...props }: ToolProps) => (
  <Collapsible
    className={cn("group not-prose w-full min-w-0", className)}
    {...props}
  />
);

const statusIcons: Record<StepStatus, ReactNode> = {
  running: <ClockIcon className="size-4 animate-pulse" />,
  ok: <CheckCircleIcon className="size-4 text-success" />,
  failed: <XCircleIcon className="size-4 text-destructive" />,
  denied: <XCircleIcon className="size-4 text-warning" />,
};

export type ToolHeaderProps = {
  title: ReactNode;
  state: StepStatus;
  className?: string;
};

export const ToolHeader = ({ className, title, state }: ToolHeaderProps) => (
  <CollapsibleTrigger
    className={cn(
      "flex w-full min-w-0 items-start gap-2 rounded-md py-0.5 text-left text-muted-foreground text-sm hover:text-foreground",
      FOCUS_RING,
      className,
    )}
  >
    <span aria-hidden className="flex h-5 shrink-0 items-center">
      {statusIcons[state]}
    </span>
    <span className="min-w-0 flex-1 wrap-break-word">{title}</span>
    <CaretDownIcon
      aria-hidden
      className="mt-0.5 size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180"
    />
  </CollapsibleTrigger>
);

export type ToolContentProps = ComponentProps<typeof CollapsibleContent>;

export const ToolContent = ({ className, ...props }: ToolContentProps) => (
  <CollapsibleContent
    className={cn(
      "data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-top-2 data-[state=open]:slide-in-from-top-2 space-y-4 p-4 text-popover-foreground outline-none data-[state=closed]:animate-out data-[state=open]:animate-in",
      className,
    )}
    {...props}
  />
);

export type ToolInputProps = ComponentProps<"div"> & {
  label: string;
  input: unknown;
};

export const ToolInput = ({
  className,
  label,
  input,
  ...props
}: ToolInputProps) => (
  <div className={cn("space-y-2 overflow-hidden", className)} {...props}>
    <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {label}
    </h4>
    <div className="rounded-md bg-muted/50">
      <CodeText text={JSON.stringify(input, null, 2)} />
    </div>
  </div>
);

export type ToolOutputProps = ComponentProps<"div"> & {
  label: string;
  output: string;
};

export const ToolOutput = ({
  className,
  label,
  output,
  ...props
}: ToolOutputProps) => (
  <div className={cn("space-y-2", className)} {...props}>
    <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {label}
    </h4>
    <div className="rounded-md bg-muted/50 text-foreground text-xs">
      <CodeText text={output} />
    </div>
  </div>
);

// It wraps and never scrolls sideways (docs/ui.md §9).
const CodeText = ({ text }: { text: string }) => (
  <pre className="whitespace-pre-wrap wrap-break-word p-3 font-mono text-foreground text-xs">
    {text}
  </pre>
);
