import {
  FOCUS_RING,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  cn,
  useLocale,
} from "@shelter/sdk";
import { type ComponentProps, type ReactNode, useId, useState } from "react";
import { useT } from "./i18n";
import { type Draft, partProblem } from "./drafts";
import { type Problem, descriptionOf, limitsOf, problemText } from "./settings";
import type { Expose } from "./types.gen";

// A description longer than this folds to two lines, with a button that shows the rest.
const LONG_DESCRIPTION = 140;

export interface FieldIds {
  control: string;
  label: string;
  line: string;
}

export function useFieldIds(): FieldIds {
  const id = useId();
  return { control: `${id}-control`, label: `${id}-label`, line: `${id}-line` };
}

export interface FrameText {
  label: string;
  ids: FieldIds;
  limits: string | null;
  description: string | null;
  error: string | null;
  labelHidden: boolean;
}

export function describedBy(text: FrameText): string | undefined {
  if (text.error !== null) return text.ids.line;
  if (text.labelHidden) return undefined;
  if (helpText(text.limits, text.description) === null) return undefined;
  return text.ids.line;
}

export function helpText(
  limits: string | null,
  description: string | null,
): string | null {
  const text = [limits, description]
    .filter((part) => part !== null)
    .join(" · ");
  return text === "" ? null : text;
}

interface FieldFrameProps
  extends FrameText, Omit<ComponentProps<"div">, "children"> {
  note?: ReactNode;
  labelsControl?: boolean;
  side?: ReactNode;
  children?: ReactNode;
}

export function FieldFrame({
  label,
  ids,
  limits,
  description,
  error,
  labelHidden,
  note,
  labelsControl = true,
  side,
  children,
  className,
  ...field
}: FieldFrameProps) {
  return (
    <Field
      {...field}
      data-invalid={error !== null || undefined}
      className={cn("min-w-0", className)}
    >
      <div
        className={cn(
          "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1",
          labelHidden && "sr-only",
        )}
      >
        <FieldLabel
          id={ids.label}
          htmlFor={labelsControl ? ids.control : undefined}
          className="min-w-0"
        >
          {label}
        </FieldLabel>
        {note}
        {side !== undefined && !labelHidden && (
          <span className="ml-auto flex items-center gap-2">{side}</span>
        )}
      </div>
      {/* With its label hidden, a switch takes the row on its own. */}
      {side !== undefined && labelHidden && (
        <span className="flex h-9 items-center gap-2">{side}</span>
      )}
      {children}
      {error !== null ? (
        <FieldError id={ids.line}>{error}</FieldError>
      ) : labelHidden ? null : (
        <Help id={ids.line} limits={limits} description={description} />
      )}
    </Field>
  );
}

export function Help({
  id,
  limits,
  description,
}: {
  id: string;
  limits: string | null;
  description: string | null;
}) {
  const t = useT();
  const [unfolded, setUnfolded] = useState(false);
  const text = helpText(limits, description);
  if (text === null) return null;
  const long = text.length > LONG_DESCRIPTION;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <FieldDescription
        id={id}
        className={long && !unfolded ? "line-clamp-2" : undefined}
      >
        {text}
      </FieldDescription>
      {long && (
        <button
          type="button"
          aria-expanded={unfolded}
          aria-controls={id}
          className={cn(
            "rounded-sm text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline",
            FOCUS_RING,
          )}
          onClick={() => setUnfolded(!unfolded)}
        >
          {t(unfolded ? "settings.less" : "settings.more")}
        </button>
      )}
    </div>
  );
}

export interface PartProps {
  expose: Expose;
  draft: Draft;
  label: string;
  optional: boolean;
  disabled: boolean;
  item?: boolean;
  onChange(draft: Draft): void;
  onEnter(): void;
}

interface PartFrame {
  frame: FrameText;
  describedBy: string | undefined;
  problem: Problem | null;
}

export function usePartFrame({
  expose,
  draft,
  label,
  optional,
  item = false,
}: PartProps): PartFrame {
  const t = useT();
  const locale = useLocale();
  const ids = useFieldIds();
  const limits = limitsOf(expose, locale, t);
  const problem = partProblem(expose, draft, optional);
  const frame: FrameText = {
    label,
    ids,
    limits,
    description: descriptionOf(expose),
    error: problem === null ? null : problemText(problem, limits, t),
    labelHidden: item,
  };
  return { frame, describedBy: describedBy(frame), problem };
}
