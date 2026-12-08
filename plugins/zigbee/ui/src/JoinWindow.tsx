import {
  ArrowClockwiseIcon,
  PlugsConnectedIcon,
  PlugsIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  Button,
  type Entity,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  cn,
  intlTag,
  useLocale,
  useNow,
} from "@shelter/sdk";
import { type Ref, useId, useState } from "react";
import { useOutcome, zigbee } from "./calls";
import { type Translate, useT } from "./i18n";
import { Panel } from "./surfaces";
import {
  LONGEST_WINDOW_S,
  type Milestone,
  milestoneOf,
  secondsLeft,
} from "./pairing";
import type { Pairing } from "./types.gen";
import { clock } from "./parts";

const TICK_MS = 1000;
const EVERY = "every";

export function JoinWindow({
  connection,
  pairing,
  routers,
  blocked,
  changed,
  openButton,
}: {
  connection: string;
  pairing: Pairing;
  routers: Entity[];
  blocked: string | null;
  changed(): void;
  openButton?: Ref<HTMLButtonElement>;
}) {
  const t = useT();
  const locale = useLocale();
  const now = useNow(TICK_MS).getTime();
  const titleId = useId();
  const [picked, setPicked] = useState(EVERY);
  // A router that has gone, or is unavailable, since it was picked is no choice.
  const router = routers.some(
    (r) => r.id === picked && r.state?.status !== "offline",
  )
    ? picked
    : EVERY;
  const opening = useOutcome();
  const closing = useOutcome();
  const left = secondsLeft(pairing, now);
  const open = pairing.open;
  const busy = opening.outcome === "pending" || closing.outcome === "pending";

  const openThrough = (through: string | null) =>
    opening.run(
      zigbee.call(
        connection,
        "zigbee.open_network",
        through === null
          ? { seconds: LONGEST_WINDOW_S }
          : { seconds: LONGEST_WINDOW_S, router: through },
      ),
      changed,
    );
  const close = () =>
    closing.run(zigbee.call(connection, "zigbee.close_network", {}), changed);

  const until =
    pairing.ends_at == null
      ? ""
      : new Intl.DateTimeFormat(intlTag(locale), {
          hour: "2-digit",
          minute: "2-digit",
        }).format(pairing.ends_at * 1000);
  const windowRouter =
    pairing.router === null
      ? undefined
      : routers.find((r) => r.id === pairing.router);
  const through = windowRouter?.name ?? null;
  // A window through a router that has gone or is unavailable extends through every router.
  const extendsEvery =
    pairing.router !== null &&
    (windowRouter === undefined || windowRouter.state?.status === "offline");

  return (
    <Panel
      labelledBy={titleId}
      className="items-center gap-5 shadow-xs sm:flex-row sm:items-center sm:gap-6 sm:p-6"
    >
      <CountdownRing open={open} left={left} />
      <div className="flex w-full min-w-0 flex-1 flex-col items-center gap-4 text-center sm:items-start sm:text-left">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={titleId} className="text-lg font-semibold">
            {t(open ? "pairing.open" : "pairing.closed")}
          </h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            {!open
              ? t("pairing.closedHint")
              : pairing.router === null
                ? t("pairing.openEvery", { until })
                : through === null
                  ? t("pairing.openRouter", { until })
                  : t("pairing.openThrough", { until, router: through })}
          </p>
          {open && extendsEvery && (
            <p className="max-w-prose text-sm text-warning">
              {through === null
                ? t("pairing.routerGoneUnnamed")
                : t("pairing.routerGone", { router: through })}
            </p>
          )}
          <p aria-live="polite" className="sr-only">
            {open ? milestoneText(milestoneOf(left), t) : t("pairing.closed")}
          </p>
        </div>
        {open ? (
          <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
            <Button
              variant="outline"
              disabled={busy || blocked !== null}
              aria-busy={opening.outcome === "pending"}
              onClick={() => openThrough(extendsEvery ? null : pairing.router)}
            >
              {opening.outcome === "pending" ? (
                <Spinner aria-hidden className="motion-reduce:animate-none" />
              ) : (
                <ArrowClockwiseIcon aria-hidden />
              )}
              {t(extendsEvery ? "pairing.extendEvery" : "pairing.extend")}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              aria-busy={closing.outcome === "pending"}
              onClick={close}
            >
              {closing.outcome === "pending" ? (
                <Spinner aria-hidden className="motion-reduce:animate-none" />
              ) : (
                <XIcon aria-hidden />
              )}
              {t("cover.close")}
            </Button>
          </div>
        ) : (
          <div className="flex w-full flex-col items-stretch gap-3 sm:max-w-md sm:flex-row sm:items-end">
            <RouterPicker
              routers={routers}
              value={router}
              disabled={busy}
              onChange={setPicked}
            />
            <Button
              ref={openButton}
              size="lg"
              className="sm:shrink-0"
              disabled={busy || blocked !== null}
              aria-busy={opening.outcome === "pending"}
              onClick={() => openThrough(router === EVERY ? null : router)}
            >
              {opening.outcome === "pending" ? (
                <Spinner aria-hidden className="motion-reduce:animate-none" />
              ) : (
                <PlugsConnectedIcon aria-hidden />
              )}
              {t("pairing.openNetwork")}
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}

function RouterPicker({
  routers,
  value,
  disabled,
  onChange,
}: {
  routers: Entity[];
  value: string;
  disabled: boolean;
  onChange(value: string): void;
}) {
  const t = useT();
  const id = useId();
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-left">
      <Label htmlFor={id}>{t("pairing.through")}</Label>
      <Select value={value} disabled={disabled} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={EVERY}>{t("pairing.everyRouter")}</SelectItem>
          {routers.map((router) => (
            <SelectItem
              key={router.id}
              value={router.id}
              disabled={router.state?.status === "offline"}
            >
              {router.state?.status === "offline"
                ? t("pairing.routerAway", { name: router.name })
                : router.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function milestoneText(milestone: Milestone, t: Translate): string {
  switch (milestone.kind) {
    case "minutes":
      return t("pairing.minutesLeft", { count: milestone.count });
    case "underMinute":
      return t("pairing.underMinute");
    case "under30":
      return t("pairing.under30");
    case "under10":
      return t("pairing.under10");
    case "closing":
      return t("pairing.closing");
  }
}

const CLOSING_SOON_S = 30;

function CountdownRing({ open, left }: { open: boolean; left: number }) {
  const t = useT();
  const share = open ? Math.min(left / LONGEST_WINDOW_S, 1) : 0;
  const soon = open && left <= CLOSING_SOON_S;
  const tone = soon ? "warning" : "success";
  return (
    <div className="relative grid size-32 shrink-0 place-items-center">
      {open && (
        <span
          aria-hidden
          data-ring="halo"
          className={cn(
            "absolute inset-2 rounded-full motion-safe:animate-pulse",
            soon ? "bg-warning/10" : "bg-success/10",
          )}
        />
      )}
      <span
        aria-hidden
        data-ring="arc"
        data-tone={tone}
        className="absolute inset-0 rounded-full [mask:radial-gradient(farthest-side,transparent_calc(100%-0.5rem),black_calc(100%-0.5rem))]"
        style={{
          background: `conic-gradient(var(--${tone}) ${share}turn, var(--muted) 0)`,
        }}
      />
      {open ? (
        <div className="relative flex flex-col items-center leading-none">
          <span
            role="timer"
            aria-label={t("pairing.timeLeft", { time: clock(left) })}
            className={cn(
              "font-mono text-3xl font-semibold tabular-nums",
              soon && "text-warning",
            )}
          >
            {clock(left)}
          </span>
          <span aria-hidden className="mt-1.5 text-xs text-muted-foreground">
            {t("pairing.left")}
          </span>
        </div>
      ) : (
        <PlugsIcon
          aria-hidden
          className="relative size-10 text-muted-foreground"
        />
      )}
    </div>
  );
}
