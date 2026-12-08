import { PlugsConnectedIcon } from "@phosphor-icons/react";
import {
  Button,
  EmptyState,
  type Entity,
  FOCUS_RING,
  Spinner,
  cn,
  stateOf,
  useOpenPage,
} from "@shelter/sdk";
import type { ReactNode } from "react";
import { useT } from "./i18n";
import { PAIRING_PAGE } from "./pairing";
import { KindTile } from "./DeviceIdentity";
import { KIND_ICON, useKindIcon } from "./kinds";
import type { Change } from "./membership";
import type { DeviceState } from "./types.gen";

export const PICK_ROW = cn(
  "flex min-h-11 min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50 motion-reduce:transition-none",
  FOCUS_RING,
);

export function PickerDevice({
  nameId,
  glyph,
  name,
  line,
  warning,
  children,
  action,
}: {
  nameId?: string;
  glyph: ReactNode;
  name: string;
  line: string | null;
  warning: string | null;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <>
      {glyph}
      <div className="flex min-w-0 flex-1 flex-col">
        <span id={nameId} className="truncate text-sm font-medium">
          {name}
        </span>
        <span
          className={cn(
            "truncate text-xs",
            warning === null ? "text-muted-foreground" : "text-warning",
          )}
        >
          {warning ?? line}
        </span>
        {children}
      </div>
      {action}
    </>
  );
}

export const INSET = "pl-14";

export function PickerEndpoints({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <ul aria-label={label} className="flex min-w-0 flex-col divide-y border-t">
      {children}
    </ul>
  );
}

export function PairFirst({
  icon,
  title,
  hint,
  close,
}: {
  icon: typeof PlugsConnectedIcon;
  title: string;
  hint: string;
  close(): void;
}) {
  const t = useT();
  const openPage = useOpenPage();
  return (
    <EmptyState
      icon={icon}
      title={title}
      description={hint}
      action={
        <Button
          variant="outline"
          onClick={() => {
            close();
            openPage(PAIRING_PAGE, []);
          }}
        >
          <PlugsConnectedIcon aria-hidden />
          {t("devices.pair")}
        </Button>
      }
    />
  );
}

export function EndpointGlyph({
  entity,
  device,
}: {
  entity: Entity;
  device: Entity | undefined;
}) {
  if (!device)
    return (
      <KindTile
        icon={
          entity.types.includes("zigbee.light")
            ? KIND_ICON["zigbee.light"]
            : KIND_ICON["zigbee.switch"]
        }
        size="sm"
      />
    );
  return <DeviceGlyph device={device} />;
}

export function DeviceGlyph({ device }: { device: Entity }) {
  const icon = useKindIcon(device, stateOf<DeviceState>(device)?.info ?? null);
  return <KindTile icon={icon} size="sm" />;
}

export function ChangeMark({ change }: { change: Change }) {
  const t = useT();
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      <Spinner aria-hidden className="size-3 motion-reduce:animate-none" />
      {t(change === "add" ? "groups.adding" : "groups.removing")}
    </span>
  );
}
