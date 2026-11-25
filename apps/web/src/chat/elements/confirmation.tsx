// AI Elements' Confirmation (docs/ui.md §9), adapted to the agent channel: a `confirm` event
// is the request, and the card shows only while it waits. Once decided the card goes and the
// step's line says what happened, so the registry's approval states and their parts go. The
// card is an alertdialog, since it waits for the person's answer.
import { cn } from "@shelter/sdk/lib/utils";
import { Alert, AlertDescription } from "@shelter/sdk/ui/alert";
import { Button } from "@shelter/sdk/ui/button";
import type { ComponentProps } from "react";

export type ConfirmationProps = ComponentProps<typeof Alert>;

export const Confirmation = ({ className, ...props }: ConfirmationProps) => (
  <Alert
    role="alertdialog"
    className={cn("flex flex-col gap-2", className)}
    {...props}
  />
);

export type ConfirmationTitleProps = ComponentProps<typeof AlertDescription>;

export const ConfirmationTitle = ({
  className,
  ...props
}: ConfirmationTitleProps) => (
  <AlertDescription className={cn("inline", className)} {...props} />
);

export type ConfirmationActionsProps = ComponentProps<"div">;

export const ConfirmationActions = ({
  className,
  ...props
}: ConfirmationActionsProps) => (
  <div
    className={cn("flex items-center justify-end gap-2 self-end", className)}
    {...props}
  />
);

export type ConfirmationActionProps = ComponentProps<typeof Button>;

export const ConfirmationAction = (props: ConfirmationActionProps) => (
  <Button className="h-8 px-3 text-sm" type="button" {...props} />
);
