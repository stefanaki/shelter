import { CaretRightIcon } from "@phosphor-icons/react";
import { useContext, useEffect, useRef, type ReactNode } from "react";
import { useEntity } from "../../hooks";
import { DetailRouteContext } from "../../host";
import { Button } from "../ui/button";

export function DetailLink({
  entity,
  at = null,
  children,
}: {
  entity: string;
  /** The `Place` it opens at; null for the detail's top. */
  at?: string | null;
  /** What it opens, in words. */
  children: ReactNode;
}) {
  const route = useContext(DetailRouteContext);
  const seen = useEntity(entity) !== undefined;
  const button = useRef<HTMLButtonElement>(null);
  const from = route.returnedFrom;
  const cameBack = from !== null && from.entity === entity && from.at === at;
  useEffect(() => {
    if (cameBack) button.current?.focus();
  }, [cameBack]);
  if (!seen) return null;
  return (
    <Button
      ref={button}
      type="button"
      variant="outline"
      size="sm"
      className="max-w-full"
      onClick={() => route.open({ entity, at })}
    >
      <span className="truncate">{children}</span>
      <CaretRightIcon aria-hidden />
    </Button>
  );
}
