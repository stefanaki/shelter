// Asks before an operation with `confirm` (architecture §5.4), then runs it as confirmed.
import type { ReactNode } from "react";
import { useState } from "react";
import { hostState } from "../../host";
import { useSdkT } from "../../i18n";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: ReactNode;
  description?: ReactNode;
  /** The operation and its arguments, run with `confirmed` once the person agrees. */
  action: string;
  args: Record<string, unknown>;
  confirmText?: string;
  destructive?: boolean;
  /** After the call settles well. Failures are shown by the host. */
  onDone?(result: unknown): void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  action,
  args,
  confirmText,
  destructive,
  onDone,
}: ConfirmDialogProps) {
  const t = useSdkT();
  const [busy, setBusy] = useState(false);
  const confirm = () => {
    setBusy(true);
    hostState()
      .call(action, args, undefined, true)
      .then(
        (result) => {
          onOpenChange(false);
          onDone?.(result);
        },
        () => undefined,
      )
      .finally(() => setBusy(false));
  };
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t("action.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={(e) => {
              e.preventDefault(); // stay open until the call settles
              confirm();
            }}
          >
            {confirmText ?? t("action.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
