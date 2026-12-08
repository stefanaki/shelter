import {
  ArrowsClockwiseIcon,
  CheckCircleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { Button, ConfirmDialog, type IconType, useRole } from "@shelter/sdk";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { reasonOf, zigbee } from "./calls";
import { type MessageKey, useT } from "./i18n";
import { type Read, useRead } from "./readings";
import { Elapsed } from "./RunProgress";
import { Panel, PanelHeader, type Tone } from "./surfaces";
import type { Status } from "./types.gen";

export const RESTART_PLACE = "restart";

const LOOK: Record<
  Exclude<RestartView["kind"], "hidden">,
  { tone: Tone; icon: IconType | null; title: MessageKey }
> = {
  waiting: { tone: "info", icon: ArrowsClockwiseIcon, title: "restart.title" },
  restarting: { tone: "info", icon: null, title: "restart.running" },
  back: { tone: "success", icon: CheckCircleIcon, title: "restart.back" },
  failed: {
    tone: "destructive",
    icon: WarningCircleIcon,
    title: "restart.failed",
  },
};

export function RestartCard({
  connection,
  status,
  arrived = false,
  onArrived,
}: {
  connection: string;
  status: Read<Status>;
  arrived?: boolean;
  onArrived?(): void;
}) {
  const t = useT();
  const owner = useRole() === "owner";
  const restart = useRestart();
  const [confirming, setConfirming] = useState(false);
  const titleId = useId();
  const card = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const view = restartView(restart.run, status);
  const shown = owner && view.kind !== "hidden";
  // The focus goes to the heading on each arrival, and after Restart, whose button goes.
  const [focusHeading, setFocusHeading] = useState(false);
  useEffect(() => {
    if (!(focusHeading || arrived) || !shown) return;
    setFocusHeading(false);
    heading.current?.focus();
    heading.current?.scrollIntoView({ block: "nearest" });
    if (arrived) onArrived?.();
  }, [focusHeading, arrived, shown, onArrived]);
  if (!owner || view.kind === "hidden") return null;

  const { tone, icon, title } = LOOK[view.kind];
  const online = status.data?.online === true;
  const restartButton = (
    <Button
      variant="outline"
      disabled={!online}
      onClick={() => setConfirming(true)}
    >
      <ArrowsClockwiseIcon aria-hidden />
      {t(view.kind === "failed" ? "restart.retry" : "restart.restart")}
    </Button>
  );
  // Dismissed, the card goes: the focus moves on to what follows it.
  const dismiss = () => {
    const next = nextFocusable(card.current);
    restart.dismiss();
    next?.focus();
  };
  const action: ReactNode =
    view.kind === "back" ? (
      <Button variant="outline" onClick={dismiss}>
        {t("restart.dismiss")}
      </Button>
    ) : view.kind === "restarting" ? null : (
      restartButton
    );

  return (
    <div ref={card}>
      <Panel labelledBy={titleId}>
        <p role="status" className="sr-only">
          {t(title)}
        </p>
        <PanelHeader
          id={titleId}
          icon={icon ?? undefined}
          spinning={icon === null}
          tone={tone}
          title={t(title)}
          headingRef={heading}
          action={action}
        >
          <Explanation view={view} />
          {!online && (view.kind === "waiting" || view.kind === "failed") && (
            <p className="text-sm text-warning">{t("restart.offline")}</p>
          )}
        </PanelHeader>
        {view.kind === "restarting" && view.since !== null && (
          <Elapsed
            label={t("restart.running")}
            since={view.since}
            limit={RESTART_LIMIT_S}
          />
        )}
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={t("restart.confirmTitle")}
          description={t("restart.confirmText")}
          operations={zigbee}
          target={connection}
          op="zigbee.restart"
          args={{}}
          confirmText={t("restart.restart")}
          onCall={(call) => {
            restart.follow(call, status.reload);
            // The hub says the restart runs: the status follows it closely meanwhile.
            status.reload();
            setFocusHeading(true);
          }}
        />
      </Panel>
    </div>
  );
}

function Explanation({ view }: { view: RestartView }) {
  const t = useT();
  const line = (text: string) => (
    <p className="text-sm wrap-break-word text-muted-foreground">{text}</p>
  );
  switch (view.kind) {
    case "hidden":
      return null;
    case "waiting":
      return (
        <>
          {line(t("restart.what"))}
          {line(t("restart.effect"))}
        </>
      );
    case "restarting":
      return line(t("restart.runningHint"));
    case "back":
      return line(t("restart.backText"));
    case "failed":
      return view.reason === null ? null : line(view.reason);
  }
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function nextFocusable(element: HTMLElement | null): HTMLElement | null {
  if (element === null) return null;
  const all = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)];
  return (
    all.find(
      (candidate) =>
        !element.contains(candidate) &&
        element.compareDocumentPosition(candidate) &
          Node.DOCUMENT_POSITION_FOLLOWING,
    ) ?? null
  );
}

const RESTART_LIMIT_S = 90;
const STATUS_EVERY_MS = 10_000;
const RESTARTING_EVERY_MS = 3000;

export function useZigbee2mqtt(connection: string): Read<Status> {
  const read = useCallback(
    () => zigbee.query(connection, "zigbee.status", {}),
    [connection],
  );
  return useRead(read, (status) =>
    status?.restarting === true ? RESTARTING_EVERY_MS : STATUS_EVERY_MS,
  );
}

export function useCoordinator(connection: string): string | null {
  const read = useCallback(
    () => zigbee.query(connection, "zigbee.status", {}),
    [connection],
  );
  return useRead(read, () => null).data?.coordinator ?? null;
}

type Run =
  | { phase: "idle" }
  | { phase: "running"; since: number }
  | { phase: "done"; since: number; at: number }
  | { phase: "failed"; at: number; reason: string };

type RestartView =
  | { kind: "hidden" }
  | { kind: "waiting" }
  | { kind: "restarting"; since: number | null }
  | { kind: "back" }
  | { kind: "failed"; reason: string | null };

function restartView(run: Run, status: Read<Status>): RestartView {
  const now = status.data;
  switch (run.phase) {
    case "running":
      return { kind: "restarting", since: run.since };
    case "done": {
      if (!readSince(status, run.at) || now === null)
        return { kind: "restarting", since: run.since };
      if (!now.online) return { kind: "failed", reason: null };
      return now.restart_required ? { kind: "waiting" } : { kind: "back" };
    }
    case "failed":
      return readSince(status, run.at) &&
        now?.online === true &&
        !now.restart_required
        ? { kind: "back" }
        : { kind: "failed", reason: run.reason };
    case "idle":
      if (now?.restarting === true) return { kind: "restarting", since: null };
      return now?.restart_required === true
        ? { kind: "waiting" }
        : { kind: "hidden" };
  }
}

function readSince(status: Read<Status>, at: number): boolean {
  return status.askedAt !== null && status.askedAt >= at;
}

export interface Restart {
  run: Run;
  follow(call: Promise<null>, ended: () => void): void;
  dismiss(): void;
}

function useRestart(): Restart {
  const [run, setRun] = useState<Run>({ phase: "idle" });
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const follow = (call: Promise<null>, ended: () => void) => {
    const since = Date.now();
    setRun({ phase: "running", since });
    call.then(
      () => {
        setRun({ phase: "done", since, at: Date.now() });
        if (shown.current) ended();
      },
      (err: unknown) => {
        setRun({ phase: "failed", at: Date.now(), reason: reasonOf(err) });
        if (shown.current) ended();
      },
    );
  };
  return { run, follow, dismiss: () => setRun({ phase: "idle" }) };
}
