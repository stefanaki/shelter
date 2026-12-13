import type { ReactNode } from "react";
import { useState } from "react";
import type { Optimistic } from "../../host";
import { useSdkT } from "../../i18n";
import type { Operation, Operations } from "../../operations";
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
import { Spinner } from "../ui/spinner";

interface ConfirmDialogProps<
  Ops extends Record<keyof Ops, Operation>,
  Op extends keyof Ops & string,
> {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: ReactNode;
  description?: ReactNode;
  /** Between the question and the buttons: choices the call takes (a removal's options). */
  children?: ReactNode;
  /** The call, made with `confirmed` once the person agrees. */
  operations: Operations<Ops>;
  target: string;
  op: Op;
  args: Ops[Op]["args"];
  /** Shown as soon as the person agrees, and rolled back if the call fails. */
  optimistic?: Optimistic;
  confirmText?: string;
  destructive?: boolean;
  /** After the call settles well. Failures are shown by the host. */
  onDone?(result: Ops[Op]["result"]): void;
  /** For a call that runs long (a restart), in place of the spinner and `onDone`: the
   * dialog closes as soon as the person agrees and hands the call over, and the caller shows
   * its progress and how it ended: the host does not show its failure. */
  onCall?(call: Promise<Ops[Op]["result"]>): void;
}

export function ConfirmDialog<
  Ops extends Record<keyof Ops, Operation>,
  Op extends keyof Ops & string,
>({
  open,
  onOpenChange,
  title,
  description,
  children,
  operations,
  target,
  op,
  args,
  optimistic,
  confirmText,
  destructive,
  onDone,
  onCall,
}: ConfirmDialogProps<Ops, Op>) {
  const t = useSdkT();
  const [busy, setBusy] = useState(false);
  const confirm = () => {
    const call = operations.call(target, op, args, {
      confirmed: true,
      optimistic,
      quiet: onCall !== undefined,
    });
    if (onCall) {
      onOpenChange(false);
      onCall(call);
      return;
    }
    setBusy(true);
    call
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
      <AlertDialogContent
        // While its call is on its way it stays open, Escape too: the call's end closes it.
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? (
            <AlertDialogDescription>{description}</AlertDialogDescription>
          ) : null}
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>
            {t("action.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            aria-busy={busy}
            onClick={(e) => {
              e.preventDefault(); // stay open until the call settles
              confirm();
            }}
          >
            {busy && (
              <Spinner aria-hidden className="motion-reduce:animate-none" />
            )}
            {confirmText ?? t("action.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
