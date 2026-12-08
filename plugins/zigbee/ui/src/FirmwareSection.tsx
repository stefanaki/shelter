import {
  ArrowCircleUpIcon,
  ArrowsClockwiseIcon,
  CheckCircleIcon,
  ClockIcon,
  ProhibitIcon,
  QuestionIcon,
  StopIcon,
} from "@phosphor-icons/react";
import {
  Button,
  ConfirmDialog,
  type IconType,
  List,
  ListRow,
  Progress,
  Section,
  Text,
  cn,
  useHost,
} from "@shelter/sdk";
import { useState } from "react";
import { useOutcome, zigbee } from "./calls";
import { type MessageKey, type Translate, useT } from "./i18n";
import { FactRow, OutcomeNote } from "./parts";
import type { DeviceInfo, FirmwareCheck, FirmwareStarted } from "./types.gen";

interface Look {
  icon: IconType;
  colour: string;
  title: MessageKey;
}

const LOOK: Record<FirmwareStatus["kind"], Look> = {
  unsupported: {
    icon: ProhibitIcon,
    colour: "text-muted-foreground",
    title: "firmware.unsupported",
  },
  unchecked: {
    icon: QuestionIcon,
    colour: "text-muted-foreground",
    title: "firmware.unchecked",
  },
  current: {
    icon: CheckCircleIcon,
    colour: "text-success",
    title: "firmware.current",
  },
  available: {
    icon: ArrowCircleUpIcon,
    colour: "text-info",
    title: "firmware.available",
  },
  scheduled: {
    icon: ClockIcon,
    colour: "text-info",
    title: "firmware.scheduled",
  },
  updating: {
    icon: ArrowsClockwiseIcon,
    colour: "text-info",
    title: "firmware.updating",
  },
};

function statusMeta(
  status: FirmwareStatus,
  info: DeviceInfo,
  t: Translate,
): string | null {
  const installed = versionOf(info.update?.installed_version);
  switch (status.kind) {
    case "unsupported":
      return t("firmware.unsupportedHelp");
    case "unchecked":
      return t("firmware.uncheckedHelp");
    case "current":
      return installed === null
        ? null
        : t("firmware.installed", { version: installed });
    case "available":
      return t("firmware.versions", {
        from: installed ?? "—",
        to: status.latest ?? "—",
      });
    case "scheduled":
      return t("firmware.scheduledHelp");
    case "updating":
      return null;
  }
}

function checkResult(result: FirmwareCheck | null, t: Translate): string {
  if (result === null) return "";
  return result.update_available
    ? t("firmware.checkFound")
    : t("firmware.checkNone");
}

export function FirmwareSection({
  id,
  name,
  info,
  sleepy,
  owner,
  offline,
}: {
  id: string;
  name: string;
  info: DeviceInfo;
  sleepy: boolean;
  owner: boolean;
  offline: boolean;
}) {
  const t = useT();
  const notify = useHost((s) => s.notify);
  const status = firmwareOf(info);
  const check = useOutcome();
  const abort = useOutcome();
  const [checked, setChecked] = useState<FirmwareCheck | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Whether the update stopped was scheduled: once it stops, the status no longer says.
  const [abortedScheduled, setAbortedScheduled] = useState(false);
  const look = LOOK[status.kind];
  const Glyph = look.icon;
  const meta = statusMeta(status, info, t);
  const build = [info.firmware, info.date_code]
    .filter((part) => part != null)
    .join(" · ");
  const busy = check.outcome === "pending" || abort.outcome === "pending";
  const started = (result: FirmwareStarted) =>
    notify(
      t(result.scheduled ? "firmware.startedScheduled" : "firmware.started", {
        name,
      }),
    );
  const actions = owner && status.kind !== "unsupported" && (
    <>
      {isAbortable(status) ? (
        <Button
          variant="outline"
          size="sm"
          // Zigbee2MQTT drops a scheduled update by itself, so the device need not answer.
          disabled={busy || (offline && status.kind === "updating")}
          aria-busy={abort.outcome === "pending"}
          onClick={() => {
            setAbortedScheduled(status.kind === "scheduled");
            abort.run(zigbee.call(id, "zigbee.device.abort_firmware", {}));
          }}
        >
          <StopIcon aria-hidden />
          {t(
            status.kind === "scheduled"
              ? "firmware.unschedule"
              : "firmware.abort",
          )}
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={offline || busy}
          aria-busy={check.outcome === "pending"}
          onClick={() =>
            check.run(
              zigbee.call(id, "zigbee.device.check_firmware", {}),
              setChecked,
            )
          }
        >
          <ArrowsClockwiseIcon aria-hidden />
          {t("firmware.check")}
        </Button>
      )}
      {status.kind === "available" && (
        <Button
          size="sm"
          disabled={offline || busy}
          onClick={() => setConfirming(true)}
        >
          <ArrowCircleUpIcon aria-hidden />
          {t("firmware.update")}
        </Button>
      )}
    </>
  );
  return (
    <Section title={t("devices.colFirmware")}>
      <List label={t("devices.colFirmware")}>
        <FactRow
          label={t("firmware.build")}
          value={build === "" ? t("firmware.buildUnknown") : build}
        />
        <ListRow
          title={
            <span className="inline-flex items-center gap-2">
              <Glyph
                aria-hidden
                className={cn("size-4 shrink-0", look.colour)}
              />
              {t(look.title)}
            </span>
          }
          meta={
            <>
              {meta !== null && <span>{meta}</span>}
              <OutcomeNote
                outcome={check.outcome}
                pending={t("firmware.checking")}
                done={checkResult(checked, t)}
                failed={t("firmware.checkFailed")}
              />
              <OutcomeNote
                outcome={abort.outcome}
                pending={t(
                  abortedScheduled
                    ? "firmware.unscheduling"
                    : "firmware.aborting",
                )}
                done={t(
                  abortedScheduled
                    ? "firmware.unscheduled"
                    : "firmware.aborted",
                )}
                failed={t("firmware.abortFailed")}
              />
            </>
          }
          actions={actions}
        >
          {status.kind === "updating" && (
            <FirmwareProgress
              status={status}
              label={t("firmware.versions", {
                from: versionOf(info.update?.installed_version) ?? "—",
                to: versionOf(info.update?.latest_version) ?? "—",
              })}
            />
          )}
          {checked?.release_notes != null && check.outcome === "done" && (
            <Text
              role="meta"
              className="line-clamp-4 whitespace-pre-line wrap-break-word"
            >
              {checked.release_notes}
            </Text>
          )}
        </ListRow>
      </List>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("firmware.confirmTitle", { name })}
        description={t(
          sleepy ? "firmware.confirmSleepy" : "firmware.confirmText",
        )}
        operations={zigbee}
        target={id}
        op="zigbee.device.update_firmware"
        args={{}}
        confirmText={t("firmware.update")}
        onDone={started}
      />
    </Section>
  );
}

export function FirmwareProgress({
  status,
  label,
}: {
  status: Extract<FirmwareStatus, { kind: "updating" }>;
  label?: string;
}) {
  const t = useT();
  const { progress, remaining } = status;
  const figures = [
    progress === null ? null : `${Math.round(progress)}%`,
    remaining === null ? null : remainingText(remaining, t),
  ].filter((part) => part !== null);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-baseline justify-between gap-2 text-xs">
        <span className="truncate font-medium text-info">
          {label ?? t("firmware.updating")}
        </span>
        <span className="shrink-0 tabular-nums text-muted-foreground">
          {figures.length === 0 ? t("firmware.starting") : figures.join(" · ")}
        </span>
      </div>
      <Progress
        value={progress}
        aria-label={t("devices.attentionUpdate")}
        aria-valuetext={figures.join(", ") || t("firmware.starting")}
        // In the info colour of its label, on both schemes; before the first percent the
        // whole track pulses, so the bar does not read as empty.
        className={cn(
          "h-1.5 bg-info/20 *:data-[slot=progress-indicator]:bg-info",
          "data-[state=indeterminate]:animate-pulse data-[state=indeterminate]:bg-info/50",
          "motion-reduce:animate-none",
        )}
      />
    </div>
  );
}

export type FirmwareStatus =
  | { kind: "unsupported" }
  | { kind: "unchecked" }
  | { kind: "current" }
  | { kind: "available"; latest: string | null }
  | { kind: "scheduled"; latest: string | null }
  | {
      kind: "updating";
      progress: number | null;
      remaining: number | null;
    };

export function firmwareOf(info: DeviceInfo): FirmwareStatus {
  const update = info.update;
  if (update == null)
    return info.supports_ota ? { kind: "unchecked" } : { kind: "unsupported" };
  switch (update.state) {
    case "idle":
      return { kind: "current" };
    case "available":
      return { kind: "available", latest: versionOf(update.latest_version) };
    case "scheduled":
      return { kind: "scheduled", latest: versionOf(update.latest_version) };
    case "updating":
      return {
        kind: "updating",
        progress: clampedPercent(update.progress),
        remaining: update.remaining ?? null,
      };
  }
}

function isAbortable(status: FirmwareStatus): boolean {
  return status.kind === "updating" || status.kind === "scheduled";
}

export function versionOf(version: number | null | undefined): string | null {
  if (version == null) return null;
  return `0x${version.toString(16).padStart(8, "0")}`;
}

function clampedPercent(progress: number | null | undefined): number | null {
  if (progress == null) return null;
  return Math.min(100, Math.max(0, progress));
}

const MINUTE_S = 60;
const HOUR_MIN = 60;

export function remainingText(seconds: number, t: Translate): string {
  if (seconds < MINUTE_S) return t("firmware.lessThanMinute");
  const minutes = Math.round(seconds / MINUTE_S);
  if (minutes < HOUR_MIN) return t("firmware.minutesLeft", { minutes });
  const hours = Math.floor(minutes / HOUR_MIN);
  const rest = minutes % HOUR_MIN;
  if (rest === 0) return t("firmware.hoursOnlyLeft", { hours });
  return t("firmware.hoursLeft", { hours, minutes: rest });
}

export function firmwareLine(
  status: FirmwareStatus,
  t: Translate,
): string | null {
  switch (status.kind) {
    case "available":
      return t("firmware.available");
    case "scheduled":
      return t("firmware.scheduled");
    case "updating":
      return status.progress === null
        ? t("firmware.updating")
        : t("firmware.updatingPercent", {
            percent: Math.round(status.progress),
          });
    default:
      return null;
  }
}
