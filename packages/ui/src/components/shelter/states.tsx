// Presets for a slot or a query that has nothing, failed, or is on its way.
import {
  TrayIcon,
  WarningCircleIcon,
  type Icon as IconType,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useSdkT } from "../../i18n";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { Skeleton } from "../ui/skeleton";

export function EmptyState({
  icon: Icon = TrayIcon,
  title,
  description,
  action,
}: {
  icon?: IconType;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  const t = useSdkT();
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon aria-hidden />
        </EmptyMedia>
        <EmptyTitle>{title ?? t("state.empty")}</EmptyTitle>
        {description ? (
          <EmptyDescription>{description}</EmptyDescription>
        ) : null}
      </EmptyHeader>
      {action}
    </Empty>
  );
}

export function ErrorState({
  title,
  message,
  onRetry,
}: {
  title?: ReactNode;
  message?: ReactNode;
  onRetry?(): void;
}) {
  const t = useSdkT();
  return (
    <Alert variant="destructive">
      <WarningCircleIcon className="h-4 w-4" aria-hidden />
      <AlertTitle>{title ?? t("state.error")}</AlertTitle>
      {message || onRetry ? (
        <AlertDescription>
          <div className="flex flex-col items-start gap-2">
            {message}
            {onRetry ? (
              <Button variant="outline" size="sm" onClick={onRetry}>
                {t("action.retry")}
              </Button>
            ) : null}
          </div>
        </AlertDescription>
      ) : null}
    </Alert>
  );
}

/** Placeholder lines while something loads. */
export function LoadingState({ lines = 3 }: { lines?: 1 | 2 | 3 | 4 | 5 }) {
  const t = useSdkT();
  return (
    <div
      role="status"
      aria-label={t("state.loading")}
      className="flex flex-col gap-2"
    >
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton
          key={i}
          className={i === lines - 1 && lines > 1 ? "h-4 w-2/3" : "h-4 w-full"}
        />
      ))}
    </div>
  );
}
