// AI Elements' Conversation, ported to Tailwind 3 (docs/ui.md §3, §9): the run list in a
// ScrollArea that sticks to the bottom while it grows, with a button back to the latest.
// The stick-to-bottom logic is ours, on the Radix viewport, in place of `use-stick-to-bottom`.
import { cn } from "@shelter/sdk/lib/utils";
import { IconButton } from "@shelter/sdk/shelter/IconButton";
import { ScrollArea } from "@shelter/sdk/ui/scroll-area";
import { ArrowDown } from "@phosphor-icons/react";
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";

// Within this many pixels of the end counts as at the end.
const SLACK = 24;

interface Stick {
  atBottom: boolean;
  scrollToBottom(): void;
  content: RefObject<HTMLDivElement | null>;
}

const StickContext = createContext<Stick | null>(null);

function useStick(): Stick {
  const stick = useContext(StickContext);
  if (!stick) throw new Error("Conversation parts must be inside a Conversation");
  return stick;
}

/** The scroll area and, while it is scrolled up, the button back to the latest. */
export function Conversation({
  scrollLabel,
  className,
  children,
  ...props
}: ComponentProps<typeof ScrollArea> & { scrollLabel: string }) {
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const viewport = () => root.current?.querySelector<HTMLElement>("[data-radix-scroll-area-viewport]") ?? null;

  useLayoutEffect(() => {
    const view = viewport();
    if (!view) return;
    const near = () => view.scrollHeight - view.scrollTop - view.clientHeight <= SLACK;
    const follow = () => {
      if (stuck.current) view.scrollTop = view.scrollHeight;
    };
    let last = view.scrollTop;
    // Only the person scrolling up unsticks it: a scroll event from `follow` may arrive
    // after the content has grown again, when the end is no longer near.
    const scrolled = () => {
      if (near()) stuck.current = true;
      else if (view.scrollTop < last) stuck.current = false;
      last = view.scrollTop;
      setAtBottom(stuck.current);
    };
    follow();
    view.addEventListener("scroll", scrolled, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(follow);
    observer?.observe(view);
    if (content.current) observer?.observe(content.current);
    return () => {
      view.removeEventListener("scroll", scrolled);
      observer?.disconnect();
    };
  }, []);

  const scrollToBottom = useCallback(() => {
    const view = viewport();
    stuck.current = true;
    setAtBottom(true);
    if (view) view.scrollTop = view.scrollHeight;
  }, []);

  return (
    <StickContext.Provider value={{ atBottom, scrollToBottom, content }}>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ScrollArea ref={root} role="log" className={cn("min-h-0 flex-1", BLOCK, className)} {...props}>
          {children}
        </ScrollArea>
        <ScrollButton label={scrollLabel} />
      </div>
    </StickContext.Provider>
  );
}

// Radix wraps the content in `display: table`, which lets long text widen it (docs/ui.md §5).
const BLOCK = "[&>[data-radix-scroll-area-viewport]>div]:block!";

export function ConversationContent({ className, ...props }: ComponentProps<"div">) {
  const { content } = useStick();
  return <div ref={content} className={cn("mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-8 p-4 md:p-6", className)} {...props} />;
}

export function ConversationEmptyState({
  title,
  description,
  icon,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 p-8 text-center", className)}>
      {icon && <div className="text-muted-foreground">{icon}</div>}
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">{title}</h3>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

function ScrollButton({ label }: { label: string }) {
  const { atBottom, scrollToBottom } = useStick();
  if (atBottom) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
      <IconButton icon={ArrowDown} label={label} variant="outline" className="pointer-events-auto rounded-full" onClick={scrollToBottom} />
    </div>
  );
}
