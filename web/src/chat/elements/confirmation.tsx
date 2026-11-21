// AI Elements' Confirmation, ported to Tailwind 3 (docs/ui.md §3, §9): a prominent card
// while a tool call waits for the person. Once decided the card goes, and the step's line
// says what happened.
import { cn } from "@shelter/sdk/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@shelter/sdk/ui/alert";
import { Button } from "@shelter/sdk/ui/button";
import { ShieldWarning } from "@phosphor-icons/react";
import type { ComponentProps } from "react";

export function Confirmation({ className, title, children, ...props }: ComponentProps<typeof Alert> & { title: string }) {
  return (
    <Alert role="alertdialog" aria-label={title} className={cn("flex flex-col gap-3 border-warning [&>svg]:text-warning", className)} {...props}>
      <ShieldWarning className="h-4 w-4" aria-hidden />
      <AlertTitle>{title}</AlertTitle>
      {children}
    </Alert>
  );
}

export const ConfirmationRequest = AlertDescription;

export function ConfirmationActions({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-wrap items-center justify-end gap-2", className)} {...props} />;
}

export function ConfirmationAction(props: ComponentProps<typeof Button>) {
  return <Button type="button" size="sm" {...props} />;
}
