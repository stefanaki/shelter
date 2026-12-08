import { cn, Spinner, type IconType } from "@shelter/sdk";
import { useId, type ReactNode, type Ref } from "react";

export type Tone = "muted" | "info" | "success" | "warning" | "destructive";

export const TONE_SURFACE: Record<Tone, string> = {
  muted: "border-border bg-muted/40",
  info: "border-info/40 bg-info/10",
  success: "border-success/40 bg-success/10",
  warning: "border-warning/40 bg-warning/10",
  destructive: "border-destructive/40 bg-destructive/10",
};

export const TONE_TEXT: Record<Tone, string> = {
  muted: "text-muted-foreground",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

export function toneClass(tone: Tone): string {
  return `${TONE_SURFACE[tone]} ${TONE_TEXT[tone]}`;
}

export function Notice({
  tone,
  icon: Glyph,
  title,
  children,
  action,
  role = "note",
}: {
  tone: Tone;
  icon: IconType;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  role?: "note" | "status";
}) {
  const titleId = useId();
  return (
    <div
      role={role}
      aria-labelledby={titleId}
      // Its action goes beside it where the note is wide, not the screen: a side column.
      className={cn(
        "@container min-w-0 rounded-lg border p-3 text-sm",
        TONE_SURFACE[tone],
      )}
    >
      <div className="flex min-w-0 flex-col gap-3 @md:flex-row @md:items-center">
        <div className="flex min-w-0 flex-1 gap-3">
          <Glyph
            aria-hidden
            className={cn("mt-0.5 size-4 shrink-0", TONE_TEXT[tone])}
          />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p id={titleId} className="font-medium text-foreground">
              {title}
            </p>
            {children != null && (
              <div className="wrap-break-word text-muted-foreground">
                {children}
              </div>
            )}
          </div>
        </div>
        {action != null && (
          <div className="shrink-0 pl-7 @md:pl-0">{action}</div>
        )}
      </div>
    </div>
  );
}

export function Panel({
  labelledBy,
  className,
  children,
}: {
  labelledBy: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={labelledBy}
      className={cn(
        "flex flex-col gap-4 rounded-xl border bg-card p-5 text-card-foreground",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function PanelHeader({
  id,
  icon: Glyph,
  tone = "muted",
  spinning = false,
  title,
  headingRef,
  children,
  action,
}: {
  id: string;
  icon?: IconType;
  tone?: Tone;
  spinning?: boolean;
  title: string;
  headingRef?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const tiled = Glyph !== undefined || spinning;
  // Its action goes beside it where the panel is wide, not the screen: a side column.
  return (
    <div className="@container">
      <div className="flex flex-col gap-4 @lg:flex-row @lg:items-start">
        <div className="flex min-w-0 flex-1 gap-3">
          {tiled && (
            <span
              aria-hidden
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-lg border",
                toneClass(tone),
              )}
            >
              {spinning ? (
                <Spinner className="size-4.5 motion-reduce:animate-none" />
              ) : (
                Glyph && <Glyph className="size-4.5" />
              )}
            </span>
          )}
          <div
            className={cn(
              "flex min-w-0 flex-1 flex-col gap-1.5",
              tiled && "pt-1",
            )}
          >
            <h2
              id={id}
              ref={headingRef}
              tabIndex={headingRef ? -1 : undefined}
              className="text-base leading-tight font-medium outline-none"
            >
              {title}
            </h2>
            {children}
          </div>
        </div>
        {action != null && (
          <div className={cn("shrink-0", tiled && "pl-12 @lg:pl-0")}>
            {action}
          </div>
        )}
      </div>
    </div>
  );
}
