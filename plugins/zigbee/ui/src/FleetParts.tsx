import {
  ArrowCircleUpIcon,
  CheckCircleIcon,
  ClockIcon,
  ProhibitIcon,
  QuestionIcon,
} from "@phosphor-icons/react";
import { type IconType, cn, formatAgo, intlTag, useLocale } from "@shelter/sdk";
import { deviceTypeWord, powerSourceWord } from "./DeviceIdentity";
import {
  type FirmwareStatus,
  remainingText,
  versionOf,
} from "./FirmwareSection";
import type { FleetDevice } from "./fleet";
import { type Translate, useT } from "./i18n";
import {
  LINK_TEXT,
  batteryIcon,
  isLowBattery,
  isWeakLink,
  linkIcon,
  linkRating,
} from "./presence";
import { TONE_TEXT, type Tone } from "./surfaces";

function Missing({ label }: { label: string }) {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden>—</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function TypeValue({ device }: { device: FleetDevice }) {
  const t = useT();
  const info = device.state?.info;
  if (!info) return <Missing label={t("state.unknown")} />;
  return (
    <span className="flex flex-col">
      <span>{deviceTypeWord(info.device_type, t)}</span>
      {info.power_source != null && (
        <span className="text-xs text-muted-foreground">
          {powerSourceWord(info.power_source, t)}
        </span>
      )}
    </span>
  );
}

function Reading({
  icon: Glyph,
  warn,
  shown,
  spoken,
}: {
  icon: IconType;
  warn: boolean;
  shown: string;
  spoken: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 tabular-nums",
        warn && "font-medium text-warning",
      )}
    >
      <Glyph
        aria-hidden
        className={cn("size-4 shrink-0", !warn && "text-muted-foreground")}
      />
      <span aria-hidden>{shown}</span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
}

export function BatteryValue({ device }: { device: FleetDevice }) {
  const t = useT();
  const battery = device.state?.battery;
  if (battery == null)
    return (
      <Missing
        label={t(
          device.power === "battery" ? "state.unknown" : "devices.noBattery",
        )}
      />
    );
  const low = isLowBattery(battery);
  return (
    <Reading
      icon={batteryIcon(battery)}
      warn={low}
      shown={`${battery}%`}
      spoken={
        low ? t("device.batteryLowValue", { percent: battery }) : `${battery}%`
      }
    />
  );
}

export function LinkValue({ device }: { device: FleetDevice }) {
  const t = useT();
  const quality = device.state?.link_quality;
  if (quality == null) return <Missing label={t("state.unknown")} />;
  return (
    <Reading
      icon={linkIcon(quality)}
      warn={isWeakLink(quality)}
      shown={String(quality)}
      spoken={t(LINK_TEXT[linkRating(quality)], { quality })}
    />
  );
}

export function SeenValue({
  device,
  now,
}: {
  device: FleetDevice;
  now: number;
}) {
  const t = useT();
  const locale = useLocale();
  const seen = device.state?.last_seen;
  if (seen == null) return <Missing label={t("state.unknown")} />;
  const moment = new Date(seen * 1000);
  const exact = moment.toLocaleString(intlTag(locale), {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <span className="flex flex-col">
      <time dateTime={moment.toISOString()} title={exact}>
        {formatAgo(seen, locale, now)}
      </time>
      <span
        aria-hidden
        className="hidden text-xs text-muted-foreground group-focus-within:block group-hover:block"
      >
        {exact}
      </span>
    </span>
  );
}

interface FirmwareLook {
  icon: IconType;
  tone: Tone;
  text: string;
}

function firmwareLook(status: FirmwareStatus, t: Translate): FirmwareLook {
  switch (status.kind) {
    case "updating": {
      const figures = [
        status.progress === null
          ? t("firmware.updating")
          : t("devices.updating", { percent: Math.round(status.progress) }),
        status.remaining === null ? null : remainingText(status.remaining, t),
      ];
      return {
        icon: ArrowCircleUpIcon,
        tone: "info",
        text: figures.filter((part) => part !== null).join(" · "),
      };
    }
    case "available":
      return {
        icon: ArrowCircleUpIcon,
        tone: "info",
        text: t("firmware.available"),
      };
    case "scheduled":
      return { icon: ClockIcon, tone: "info", text: t("firmware.scheduled") };
    case "current":
      return {
        icon: CheckCircleIcon,
        tone: "muted",
        text: t("firmware.current"),
      };
    case "unchecked":
      return {
        icon: QuestionIcon,
        tone: "muted",
        text: t("firmware.unchecked"),
      };
    case "unsupported":
      return {
        icon: ProhibitIcon,
        tone: "muted",
        text: t("firmware.unsupported"),
      };
  }
}

export function FirmwareValue({ device }: { device: FleetDevice }) {
  const t = useT();
  const { firmware, state } = device;
  if (!firmware || !state) return <Missing label={t("state.unknown")} />;
  const { icon: Glyph, tone, text } = firmwareLook(firmware, t);
  const build =
    state.info.firmware ?? versionOf(state.info.update?.installed_version);
  return (
    <span className="flex flex-col">
      <span className={cn("inline-flex items-center gap-1.5", TONE_TEXT[tone])}>
        <Glyph aria-hidden className="size-4 shrink-0" />
        <span className={tone === "muted" ? "text-foreground" : undefined}>
          {text}
        </span>
      </span>
      {build !== null && (
        <span className="pl-5.5 font-mono text-xs text-muted-foreground">
          {build}
        </span>
      )}
    </span>
  );
}

export function AvailabilityValue({ device }: { device: FleetDevice }) {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden
        className={cn(
          "size-2 shrink-0 rounded-full",
          device.available ? "bg-success" : "bg-warning",
        )}
      />
      <span className={device.available ? undefined : "text-warning"}>
        {t(device.available ? "devices.available" : "device.unavailable")}
      </span>
    </span>
  );
}
