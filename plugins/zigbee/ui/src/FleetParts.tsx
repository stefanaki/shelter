import { ArrowCircleUpIcon, ClockIcon } from "@phosphor-icons/react";
import {
  Hint,
  type IconType,
  cn,
  formatAgo,
  intlTag,
  useLocale,
} from "@shelter/sdk";
import { deviceTypeWord, powerSourceWord } from "./DeviceIdentity";
import { type FirmwareStatus, remainingText } from "./FirmwareSection";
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
import { toneClass } from "./surfaces";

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

/** The link as signal bars, its number in the tooltip (Z3): the bars say how it is at a
 * glance; 76 of 255 says little more. */
export function LinkValue({ device }: { device: FleetDevice }) {
  const t = useT();
  const quality = device.state?.link_quality;
  if (quality == null) return <Missing label={t("state.unknown")} />;
  const Glyph = linkIcon(quality);
  const words = t(LINK_TEXT[linkRating(quality)], { quality });
  return (
    <Hint text={words} className="rounded-sm">
      <Glyph
        role="img"
        aria-label={words}
        data-link={linkRating(quality)}
        className={cn(
          "size-5 shrink-0",
          isWeakLink(quality) ? "text-warning" : "text-muted-foreground",
        )}
      />
    </Hint>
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

interface Update {
  icon: IconType;
  text: string;
}

/** What an update is doing, when there is one: nothing for a device that is up to date,
 * not checked yet or cannot be updated, which the version says enough of. */
function updateOf(status: FirmwareStatus, t: Translate): Update | null {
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
        text: figures.filter((part) => part !== null).join(" · "),
      };
    }
    case "available":
      return { icon: ArrowCircleUpIcon, text: t("firmware.available") };
    case "scheduled":
      return { icon: ClockIcon, text: t("firmware.scheduled") };
    case "current":
    case "unchecked":
    case "unsupported":
      return null;
  }
}

/** The installed version, and a badge only while an update is there to have (Z3). */
export function FirmwareValue({ device }: { device: FleetDevice }) {
  const t = useT();
  const { firmware, state } = device;
  if (!firmware || !state) return <Missing label={t("state.unknown")} />;
  const update = updateOf(firmware, t);
  // A device that reports no build may still name the OTA image it runs: worded, as a
  // number, since its hex reads as an identifier (U24).
  const image = state.info.update?.installed_version;
  const version =
    state.info.firmware ??
    (image != null
      ? t("firmware.installed", { version: String(image) })
      : null);
  return (
    <span className="flex flex-col items-start gap-1">
      {version !== null && <span className="tabular-nums">{version}</span>}
      {version === null && !update && (
        <Missing label={t("firmware.buildUnknown")} />
      )}
      {update && (
        <span
          data-update={firmware.kind}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs",
            toneClass("info"),
          )}
        >
          <update.icon aria-hidden className="size-3.5 shrink-0" />
          {update.text}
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
