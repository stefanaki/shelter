import {
  HourglassMediumIcon,
  type Icon,
  LightbulbIcon,
  PlugIcon,
  RadioButtonIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import {
  EmptyState,
  type Entity,
  ErrorState,
  Skeleton,
  usePageRoute,
} from "@shelter/sdk";
import { useCallback, useId, useMemo, useRef } from "react";
import { type MessageKey, useT } from "./i18n";
import { InstallCode } from "./InstallCode";
import { JoinCard } from "./JoinCard";
import { JoinWindow } from "./JoinWindow";
import {
  type JoinStatus,
  routersOf,
  statusOf,
  useConnectionDevices,
  usePairing,
} from "./pairing";
import { Notice, Panel, PanelHeader } from "./surfaces";
import { RESTART_PLACE, RestartCard, useZigbee2mqtt } from "./RestartCard";
import type { Join, Pairing } from "./types.gen";

export function PairingPage({ connection }: { connection: string }) {
  const t = useT();
  const route = usePageRoute();
  const devices = useConnectionDevices(connection);
  const {
    data: pairing,
    error,
    loading,
    reload,
  } = usePairing(connection, devices);
  const status = useZigbee2mqtt(connection);
  const routers = useMemo(() => routersOf(devices), [devices]);
  const openButton = useRef<HTMLButtonElement>(null);
  const leaveRestart = useCallback(() => route.replace([]), [route]);
  const offline =
    status.data && !status.data.online
      ? (status.data.problem ?? t("pairing.offline"))
      : null;

  if (loading)
    return (
      <div
        role="status"
        aria-label={t("pairing.loading")}
        className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]"
      >
        <div className="flex flex-col gap-4">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  if (!pairing)
    return (
      <ErrorState
        title={t("pairing.loadFailed")}
        message={error}
        onRetry={reload}
      />
    );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6">
      <div className="flex min-w-0 flex-col gap-4">
        <RestartCard
          connection={connection}
          status={status}
          arrived={route.path[0] === RESTART_PLACE}
          onArrived={leaveRestart}
        />
        {offline !== null && (
          <Notice
            tone="warning"
            icon={WarningIcon}
            role="status"
            title={t("pairing.unavailable")}
          >
            {offline}
          </Notice>
        )}
        {error !== null && (
          <ErrorState
            title={t("pairing.refreshFailed")}
            message={error}
            onRetry={reload}
          />
        )}
        <JoinWindow
          connection={connection}
          pairing={pairing}
          routers={routers}
          blocked={offline}
          changed={reload}
          openButton={openButton}
        />
        <Joins
          pairing={pairing}
          devices={devices}
          coordinator={status.data?.coordinator ?? null}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <InstallCode
          connection={connection}
          open={pairing.open}
          blocked={offline !== null}
          toOpen={() => openButton.current?.focus()}
        />
        <PairingGuide />
      </div>
    </div>
  );
}

const SAID: Record<JoinStatus, MessageKey> = {
  waiting: "pairing.saidWaiting",
  interviewing: "pairing.saidInterviewing",
  paired: "pairing.saidPaired",
  unsupported: "pairing.saidUnsupported",
  failed: "pairing.saidFailed",
  left: "pairing.saidLeft",
};

function Joins({
  pairing,
  devices,
  coordinator,
}: {
  pairing: Pairing;
  devices: Entity[];
  coordinator: string | null;
}) {
  const t = useT();
  const { joins } = pairing;
  const deviceOf = (join: Join) =>
    devices.find((device) => device.id === join.entity);
  const nameOf = (join: Join) => deviceOf(join)?.name ?? join.name;
  const newest = joins[0];
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={titleId} className="text-base font-medium">
          {t("pairing.joins")}
        </h2>
        {joins.length > 0 && (
          <span className="text-xs text-muted-foreground tabular-nums">
            {t("pairing.joinCount", { count: joins.length })}
          </span>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {newest ? t(SAID[statusOf(newest)], { name: nameOf(newest) }) : ""}
      </p>
      {joins.length === 0 ? (
        <NoJoins open={pairing.open} />
      ) : (
        <ul aria-label={t("pairing.joins")} className="flex flex-col gap-3">
          {joins.map((join) => (
            <JoinCard
              key={join.ieee_address}
              join={join}
              device={deviceOf(join)}
              coordinator={coordinator}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function NoJoins({ open }: { open: boolean }) {
  const t = useT();
  return (
    <EmptyState
      icon={HourglassMediumIcon}
      title={t(open ? "pairing.listening" : "pairing.noJoins")}
      description={t(open ? "pairing.listeningHint" : "pairing.noJoinsHint")}
    />
  );
}

const STEPS: MessageKey[] = [
  "pairing.guideOpen",
  "pairing.guideReset",
  "pairing.guideNear",
  "pairing.guideWatch",
];

const RESETS: { icon: Icon; title: MessageKey; how: MessageKey }[] = [
  {
    icon: LightbulbIcon,
    title: "pairing.resetBulb",
    how: "pairing.resetBulbHow",
  },
  {
    icon: RadioButtonIcon,
    title: "pairing.resetSensor",
    how: "pairing.resetSensorHow",
  },
  { icon: PlugIcon, title: "pairing.resetPlug", how: "pairing.resetPlugHow" },
];

function PairingGuide() {
  const t = useT();
  const titleId = useId();
  return (
    <Panel labelledBy={titleId}>
      <PanelHeader id={titleId} title={t("pairing.guideTitle")}>
        <p className="text-sm text-muted-foreground">
          {t("pairing.guideHint")}
        </p>
      </PanelHeader>
      <ol className="flex flex-col gap-3">
        {STEPS.map((step, index) => (
          <li key={step} className="flex gap-3 text-sm">
            <span
              aria-hidden
              className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary tabular-nums"
            >
              {index + 1}
            </span>
            <span className="pt-0.5">{t(step)}</span>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-2 border-t pt-4">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t("pairing.resetTitle")}
        </h3>
        <ul className="grid gap-2">
          {RESETS.map(({ icon: Glyph, title, how }) => (
            <li
              key={title}
              className="flex gap-3 rounded-lg bg-muted/40 p-3 text-sm"
            >
              <Glyph
                aria-hidden
                className="mt-0.5 size-5 shrink-0 text-muted-foreground"
              />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium">{t(title)}</span>
                <span className="text-xs text-muted-foreground">{t(how)}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}
