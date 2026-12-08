import { cn } from "@shelter/sdk/lib/utils";
import { Alert, AlertDescription } from "@shelter/sdk/ui/alert";
import { Button } from "@shelter/sdk/ui/button";
import type { ComponentProps } from "react";

type ConfirmationProps = ComponentProps<typeof Alert>;

export const Confirmation = ({ className, ...props }: ConfirmationProps) => (
  <Alert
    role="alertdialog"
    className={cn("flex flex-col gap-2", className)}
    {...props}
  />
);

type ConfirmationTitleProps = ComponentProps<typeof AlertDescription>;

export const ConfirmationTitle = ({
  className,
  ...props
}: ConfirmationTitleProps) => (
  <AlertDescription className={cn("inline", className)} {...props} />
);

type ConfirmationActionsProps = ComponentProps<"div">;

export const ConfirmationActions = ({
  className,
  ...props
}: ConfirmationActionsProps) => (
  <div
    className={cn("flex items-center justify-end gap-2 self-end", className)}
    {...props}
  />
);

type ConfirmationActionProps = ComponentProps<typeof Button>;

export const ConfirmationAction = (props: ConfirmationActionProps) => (
  <Button className="h-8 px-3 text-sm" type="button" {...props} />
);
