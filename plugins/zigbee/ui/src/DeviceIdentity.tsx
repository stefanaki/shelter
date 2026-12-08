import { CircleNotchIcon, CopyIcon, WarningIcon } from "@phosphor-icons/react";
import {
  type Entity,
  FOCUS_RING,
  IconButton,
  type IconType,
  Inline,
  List,
  Section,
  Stack,
  Text,
  cn,
  useHost,
} from "@shelter/sdk";
import { type ReactNode, useId } from "react";
import { type MessageKey, type Translate, useT } from "./i18n";
import { NameRow } from "./NameForm";
import { FactRow, Pill, Pills } from "./parts";
import type { DeviceInfo } from "./types.gen";
import { useKindIcon } from "./kinds";

const TILE_SIZE = {
  sm: "size-8 rounded-md [&>svg]:size-4",
  md: "size-10 rounded-lg [&>svg]:size-5",
  lg: "size-14 rounded-xl [&>svg]:size-7",
} as const;

export function KindTile({
  icon: Glyph,
  size,
}: {
  icon: IconType;
  size: keyof typeof TILE_SIZE;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center border bg-muted/50 text-muted-foreground",
        TILE_SIZE[size],
      )}
    >
      <Glyph />
    </span>
  );
}

export function modelOf(info: DeviceInfo, t: Translate): string {
  return info.model ?? info.model_id ?? t("device.unknownModel");
}

export function vendorOf(info: DeviceInfo): string | null {
  return info.vendor ?? info.manufacturer ?? null;
}

export function modelAndMaker(info: DeviceInfo, t: Translate): string {
  return [modelOf(info, t), vendorOf(info)]
    .filter((part) => part !== null)
    .join(" · ");
}

const DEVICE_TYPE: Partial<Record<string, MessageKey>> = {
  Router: "device.router",
  EndDevice: "device.endDevice",
  GreenPower: "device.greenPower",
};

const POWER_SOURCE: Partial<Record<string, MessageKey>> = {
  Battery: "device.battery",
  "Mains (single phase)": "device.powerMains",
  "Mains (3 phase)": "device.powerMains3",
  "DC Source": "device.powerDc",
  "Emergency mains constantly powered": "device.powerEmergency",
  "Emergency mains and transfer switch": "device.powerEmergency",
};

function wordOf(
  words: Partial<Record<string, MessageKey>>,
  word: string,
  t: Translate,
): string {
  const key = words[word];
  return key === undefined ? word : t(key);
}

export function deviceTypeWord(deviceType: string, t: Translate): string {
  return wordOf(DEVICE_TYPE, deviceType, t);
}

export function powerSourceWord(source: string, t: Translate): string {
  return wordOf(POWER_SOURCE, source, t);
}

export function identityMarks(info: DeviceInfo, t: Translate): ReactNode[] {
  const marks: ReactNode[] = [];
  if (!info.supported)
    marks.push(
      <Pill key="unsupported" icon={WarningIcon} tone="warning">
        {t("device.unsupported")}
      </Pill>,
    );
  if (info.interview_state === "FAILED")
    marks.push(
      <Pill key="interview" icon={WarningIcon} tone="warning">
        {t("actions.interviewFailed")}
      </Pill>,
    );
  if (
    info.interview_state === "IN_PROGRESS" ||
    info.interview_state === "PENDING"
  )
    marks.push(
      <Pill key="interview" icon={CircleNotchIcon} tone="info">
        {t("device.interviewing")}
      </Pill>,
    );
  return marks;
}

export function identityLine(info: DeviceInfo, t: Translate): string | null {
  if (info.interview_state === "FAILED") return t("actions.interviewFailed");
  if (!info.supported) return t("device.unsupported");
  return null;
}

export function IdentityHeader({
  icon,
  info,
}: {
  icon: IconType;
  info: DeviceInfo;
}) {
  const t = useT();
  const model = modelOf(info, t);
  const vendor = vendorOf(info);
  return (
    <Inline gap={4} align="start">
      <KindTile icon={icon} size="lg" />
      <Stack gap={2} className="min-w-0 flex-1">
        <Stack gap={1}>
          <Text role="title">{info.description ?? model}</Text>
          <Text role="muted">
            {info.description == null
              ? (vendor ?? t("device.unknownVendor"))
              : [vendor, model].filter((part) => part !== null).join(" · ")}
          </Text>
        </Stack>
        <Pills label={t("climate.marks")}>{identityMarks(info, t)}</Pills>
      </Stack>
    </Inline>
  );
}

export function AboutSection({
  id,
  name,
  info,
  owner,
}: {
  id: string;
  name: string;
  info: DeviceInfo | null;
  owner: boolean;
}) {
  const t = useT();
  const notify = useHost((s) => s.notify);
  // The browser gives no clipboard to a page served over plain HTTP.
  const clipboard = window.isSecureContext ? navigator.clipboard : null;
  const copy = (text: string) =>
    void clipboard
      ?.writeText(text)
      .then(() => notify(t("device.copied")))
      .catch(() => notify(t("device.copyFailed")));
  if (info === null)
    return (
      <Section title={t("device.about")}>
        <List label={t("device.about")}>
          <NameRow
            id={id}
            name={name}
            owner={owner}
            coordinator={{ from: "rename" }}
          />
        </List>
      </Section>
    );
  const zigbeeId = [info.manufacturer, info.model_id]
    .filter((part) => part != null)
    .join(" · ");
  return (
    <Section title={t("device.about")}>
      <List label={t("device.about")}>
        <NameRow
          id={id}
          name={name}
          owner={owner}
          coordinator={{ from: "rename" }}
        />
        <FactRow
          label={t("device.ieee")}
          value={info.ieee_address}
          mono
          action={
            clipboard && (
              <IconButton
                icon={CopyIcon}
                label={t("device.copy")}
                variant="ghost"
                size="sm"
                // Its row keeps the height of a row without one.
                className="-my-1.5"
                onClick={() => copy(info.ieee_address)}
              />
            )
          }
        />
        <FactRow
          label={t("device.type")}
          value={deviceTypeWord(info.device_type, t)}
        />
        {info.power_source != null && (
          <FactRow
            label={t("device.power")}
            value={powerSourceWord(info.power_source, t)}
          />
        )}
        {zigbeeId !== "" && (
          <FactRow label={t("device.zigbeeId")} value={zigbeeId} />
        )}
      </List>
    </Section>
  );
}

export function DeviceName({
  entity,
  info,
  size,
  line,
  children,
}: {
  entity: Entity;
  info: DeviceInfo | null;
  size: "sm" | "md";
  line?: string;
  children?: ReactNode;
}) {
  const t = useT();
  const extraId = useId();
  const icon = useKindIcon(entity, info);
  const model = info ? modelAndMaker(info, t) : null;
  const warning = line ?? (model === null ? t("devices.notDescribed") : null);
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <KindTile icon={icon} size={size} />
      <div className="flex min-w-0 flex-col">
        <button
          type="button"
          aria-describedby={children == null ? undefined : extraId}
          className={cn(
            "-mx-1 truncate rounded-sm px-1 text-left text-sm font-medium group-hover:underline",
            FOCUS_RING,
          )}
        >
          {entity.name}
        </button>
        <span
          className={cn(
            "truncate text-xs",
            warning === null ? "text-muted-foreground" : "text-warning",
          )}
        >
          {warning ?? model}
        </span>
        {children != null && (
          <span id={extraId} className="truncate text-xs">
            {children}
          </span>
        )}
      </div>
    </div>
  );
}

export function DeviceCardItem({
  onOpen,
  warning = false,
  className,
  children,
}: {
  onOpen(): void;
  warning?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <li
      onClick={onOpen}
      className={cn(
        "group flex min-w-0 cursor-pointer rounded-xl border bg-card p-4 text-card-foreground transition-colors hover:bg-accent/40 motion-reduce:transition-none",
        warning && "border-warning/40",
        className,
      )}
    >
      {children}
    </li>
  );
}
