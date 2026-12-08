import {
  ArrowsClockwiseIcon,
  CheckCircleIcon,
  CheckIcon,
  CircleIcon,
  CpuIcon,
  SignInIcon,
  SignOutIcon,
  WarningIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import {
  Badge,
  Button,
  DetailLink,
  type Entity,
  type IconType,
  List,
  Spinner,
  cn,
  intlTag,
  stateOf,
  useLocale,
} from "@shelter/sdk";
import type { ReactNode } from "react";
import { useOutcome, zigbee } from "./calls";
import { KindTile, modelOf, vendorOf } from "./DeviceIdentity";
import { type MessageKey, type Translate, useT } from "./i18n";
import { useKindIcon } from "./kinds";
import { NameRow } from "./NameForm";
import { OutcomeNote } from "./parts";
import { type Tone, toneClass } from "./surfaces";
import { type JoinStatus, type Step, statusOf, stepsOf } from "./pairing";
import type { DeviceState, Join } from "./types.gen";

const STATUS: Record<
  JoinStatus,
  { word: MessageKey; tone: Tone; icon: IconType | null }
> = {
  waiting: { word: "pairing.statusWaiting", tone: "muted", icon: null },
  interviewing: {
    word: "pairing.statusInterviewing",
    tone: "info",
    icon: null,
  },
  paired: { word: "pairing.statusPaired", tone: "success", icon: CheckIcon },
  unsupported: {
    word: "pairing.statusUnsupported",
    tone: "warning",
    icon: WarningIcon,
  },
  failed: {
    word: "pairing.statusFailed",
    tone: "destructive",
    icon: XCircleIcon,
  },
  left: { word: "pairing.statusLeft", tone: "muted", icon: SignOutIcon },
};

export function JoinCard({
  join,
  device,
  coordinator,
}: {
  join: Join;
  device: Entity | undefined;
  coordinator: string | null;
}) {
  const t = useT();
  const status = statusOf(join);
  const name = device?.name ?? join.name;
  const info = stateOf<DeviceState>(device)?.info ?? null;
  const made = info
    ? [modelOf(info, t), vendorOf(info)].filter(Boolean).join(" · ")
    : null;
  return (
    <li className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4 text-card-foreground">
      <div className="flex min-w-0 items-start gap-3">
        {device ? (
          <DeviceTile device={device} />
        ) : (
          <KindTile icon={CpuIcon} size="md" />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="truncate text-sm font-medium">{name}</h3>
          {made && (
            <p className="truncate text-xs text-muted-foreground">{made}</p>
          )}
          <p className="truncate font-mono text-xs text-muted-foreground">
            {join.ieee_address}
          </p>
        </div>
        <StatusBadge status={status} />
      </div>
      <Timeline steps={stepsOf(join)} />
      <JoinActions device={device} status={status} coordinator={coordinator} />
    </li>
  );
}

function DeviceTile({ device }: { device: Entity }) {
  const info = stateOf<DeviceState>(device)?.info ?? null;
  return <KindTile icon={useKindIcon(device, info)} size="md" />;
}

function StatusBadge({ status }: { status: JoinStatus }) {
  const t = useT();
  const { word, tone, icon: Glyph } = STATUS[status];
  return (
    <Badge variant="outline" className={cn("shrink-0", toneClass(tone))}>
      {status === "interviewing" ? (
        <Spinner aria-hidden className="size-3 motion-reduce:animate-none" />
      ) : (
        Glyph && <Glyph aria-hidden />
      )}
      {t(word)}
    </Badge>
  );
}

type Mark = "done" | "running" | "failed" | "warning" | "quiet" | "waiting";

const MARK_CLASS: Record<Mark, string> = {
  done: toneClass("success"),
  running: toneClass("info"),
  failed: toneClass("destructive"),
  warning: toneClass("warning"),
  quiet: toneClass("muted"),
  waiting: "border-dashed border-border bg-card text-muted-foreground",
};

function Timeline({ steps }: { steps: Step[] }) {
  const t = useT();
  const locale = useLocale();
  const time = new Intl.DateTimeFormat(intlTag(locale), {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  return (
    <ol aria-label={t("pairing.steps")} className="flex flex-col">
      {steps.map((step, index) => {
        const last = index === steps.length - 1;
        const { mark, icon, title, detail } = describe(step, t);
        const at =
          "at" in step && step.at != null ? time.format(step.at * 1000) : null;
        return (
          <li
            key={step.kind}
            className="relative flex min-w-0 gap-3 pb-3 last:pb-0"
          >
            {!last && (
              <span
                aria-hidden
                className="absolute top-6 bottom-0 left-3 w-px -translate-x-1/2 bg-border"
              />
            )}
            <StepMark mark={mark} icon={icon} />
            <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
              <div className="flex min-w-0 items-baseline justify-between gap-3">
                <span
                  className={cn(
                    "text-sm",
                    mark === "failed" && "text-destructive",
                    mark === "warning" && "text-warning",
                    (mark === "quiet" || mark === "waiting") &&
                      "text-muted-foreground",
                  )}
                >
                  {title}
                </span>
                {at && (
                  <time className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                    {at}
                  </time>
                )}
              </div>
              {detail}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function StepMark({ mark, icon: Glyph }: { mark: Mark; icon: IconType }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full border",
        MARK_CLASS[mark],
      )}
    >
      {mark === "running" ? (
        <Spinner className="size-3.5 motion-reduce:animate-none" />
      ) : (
        <Glyph className="size-3.5" />
      )}
    </span>
  );
}

interface Described {
  mark: Mark;
  icon: IconType;
  title: string;
  detail?: ReactNode;
}

function describe(step: Step, t: Translate): Described {
  switch (step.kind) {
    case "joined":
      return { mark: "done", icon: SignInIcon, title: t("pairing.stepJoined") };
    case "waiting":
      return {
        mark: "waiting",
        icon: CircleIcon,
        title: t("pairing.stepWaiting"),
      };
    case "started":
      return step.running
        ? {
            mark: "running",
            icon: ArrowsClockwiseIcon,
            title: t("actions.interviewing"),
            detail: (
              <p className="text-xs text-muted-foreground">
                {t("pairing.interviewingHint")}
              </p>
            ),
          }
        : {
            mark: "done",
            icon: ArrowsClockwiseIcon,
            title: t("pairing.stepStarted"),
          };
    case "succeeded":
      return {
        mark: "done",
        icon: CheckCircleIcon,
        title: t("pairing.stepSucceeded"),
      };
    case "failed":
      return {
        mark: "failed",
        icon: XCircleIcon,
        title: t("actions.interviewFailed"),
        detail: (
          <p
            className={cn(
              "rounded-md border px-2.5 py-2 text-xs wrap-break-word",
              toneClass("destructive"),
            )}
          >
            {step.reason ?? t("pairing.noReason")}
          </p>
        ),
      };
    case "supported":
      return {
        mark: "done",
        icon: CheckIcon,
        title: t("pairing.stepSupported"),
      };
    case "unsupported":
      return {
        mark: "warning",
        icon: WarningIcon,
        title: t("device.unsupported"),
        detail: (
          <p className="text-xs text-muted-foreground">
            {t("pairing.unsupportedHint")}
          </p>
        ),
      };
    case "left":
      return { mark: "quiet", icon: SignOutIcon, title: t("pairing.stepLeft") };
  }
}

function JoinActions({
  device,
  status,
  coordinator,
}: {
  device: Entity | undefined;
  status: JoinStatus;
  coordinator: string | null;
}) {
  const t = useT();
  const retry = useOutcome();
  if (!device || status === "left") return null;
  if (status === "failed")
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-3">
        <Button
          variant="outline"
          size="sm"
          disabled={
            retry.outcome === "pending" || device.state?.status === "offline"
          }
          aria-busy={retry.outcome === "pending"}
          onClick={() =>
            retry.run(zigbee.call(device.id, "zigbee.device.interview", {}))
          }
        >
          <ArrowsClockwiseIcon aria-hidden />
          {t("pairing.retry")}
        </Button>
        <OutcomeNote
          outcome={retry.outcome}
          pending={t("actions.interviewing")}
          done={t("actions.interviewed")}
          failed={t("actions.interviewFailed")}
        />
        <span className="ml-auto">
          <DetailLink entity={device.id}>{t("pairing.openDevice")}</DetailLink>
        </span>
      </div>
    );
  if (status !== "paired" && status !== "unsupported") return null;
  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      <List label={t("pairing.device")}>
        <NameRow
          id={device.id}
          name={device.name}
          owner
          coordinator={{ from: "page", address: coordinator }}
        />
      </List>
      <div className="flex justify-end">
        <DetailLink entity={device.id}>{t("pairing.openDevice")}</DetailLink>
      </div>
    </div>
  );
}
