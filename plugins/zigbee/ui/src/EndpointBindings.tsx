import {
  ArrowRightIcon,
  LinkBreakIcon,
  QuestionIcon,
  ShareNetworkIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { type Entity, IconButton, Spinner, cn } from "@shelter/sdk";
import { useId } from "react";
import {
  type BindingRow,
  type Target,
  type UnbindArgs,
  type UnbindFocus,
  clusterName,
  isBindable,
  isReport,
  rowsOf,
  rowsWithArriving,
  targetName,
  targetOf,
  unbindArgs,
} from "./bindings";
import type { BindingChanges, BindingFailure } from "./bindingChanges";
import { endpointName } from "./groups";
import { type Translate, useT } from "./i18n";
import { toneClass } from "./surfaces";
import type { DeviceEndpoint } from "./types.gen";
import { KindTile } from "./DeviceIdentity";
import { DeviceGlyph } from "./PickerParts";
import { KIND_ICON } from "./kinds";

export function EndpointBindings({
  device,
  endpoint,
  devices,
  groups,
  unbinding,
  binding,
  waits,
  focus,
  onUnbind,
}: {
  device: Entity;
  endpoint: DeviceEndpoint;
  devices: ReadonlyMap<string, Entity>;
  groups: ReadonlyMap<number, Entity>;
  unbinding: BindingChanges;
  binding: BindingChanges;
  waits: boolean;
  focus: UnbindFocus;
  onUnbind(row: BindingRow, args: UnbindArgs, target: Target): void;
}) {
  const t = useT();
  const headingId = useId();
  const name = endpointName(endpoint.name, endpoint.endpoint, t);
  const stated = new Map(rowsOf(endpoint).map((row) => [row.key, row]));
  const rows = rowsWithArriving(endpoint, binding.changing);
  const sends = endpoint.output_clusters.filter(isBindable);
  const ofThis = (failure: BindingFailure | null) =>
    failure?.row.endpoint === endpoint.endpoint ? failure : null;
  const notUnbound = ofThis(unbinding.failed);
  // A refused bind says why in the form; a partial one says here which clusters it missed.
  const partlyBound =
    binding.failed?.reason === null ? ofThis(binding.failed) : null;
  return (
    <section
      aria-labelledby={headingId}
      className="@container flex min-w-0 flex-col"
    >
      <div className="flex min-w-0 flex-col gap-0.5 px-4 pt-3 pb-2">
        <h2
          id={headingId}
          ref={(heading) => {
            if (heading) focus.headings.set(endpoint.endpoint, heading);
            else focus.headings.delete(endpoint.endpoint);
          }}
          tabIndex={-1}
          className="text-sm font-medium outline-none"
        >
          {name}
        </h2>
        {sends.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {t("bindings.sends", {
              clusters: sends
                .map((cluster) => clusterName(cluster, t))
                .join(" · "),
            })}
          </p>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground">
          {t("bindings.noBindings")}
        </p>
      ) : (
        <ul
          aria-label={t("bindings.endpointBindings", { endpoint: name })}
          className="flex min-w-0 flex-col divide-y"
        >
          {rows.map((row) => {
            const target = targetOf(row.target, devices, groups);
            const known = stated.get(row.key);
            // A bind to a known row adds clusters: those alone are on their way.
            let change: "bind" | "unbind" | null = null;
            if (unbinding.changing.has(row.key)) change = "unbind";
            else if (known === undefined && binding.changing.has(row.key))
              change = "bind";
            const arriving =
              known === undefined
                ? []
                : row.clusters.filter(
                    (cluster) => !known.clusters.includes(cluster),
                  );
            return (
              <Row
                key={row.key}
                row={row}
                target={target}
                args={
                  known === undefined ? null : unbindArgs(device, known, target)
                }
                change={change}
                arriving={arriving}
                waits={waits}
                endpoint={name}
                buttonRef={(button) => {
                  if (button) focus.buttons.set(row.key, button);
                  else focus.buttons.delete(row.key);
                }}
                onUnbind={onUnbind}
              />
            );
          })}
        </ul>
      )}
      <p
        role="status"
        className={cn(
          "flex flex-col gap-1 px-4 text-xs",
          (notUnbound || partlyBound) && "pb-3",
        )}
      >
        {notUnbound && (
          <FailureLine
            failure={notUnbound}
            devices={devices}
            groups={groups}
            kind="unbind"
          />
        )}
        {partlyBound && (
          <FailureLine
            failure={partlyBound}
            devices={devices}
            groups={groups}
            kind="bind"
          />
        )}
      </p>
    </section>
  );
}

function FailureLine({
  failure,
  devices,
  groups,
  kind,
}: {
  failure: BindingFailure;
  devices: ReadonlyMap<string, Entity>;
  groups: ReadonlyMap<number, Entity>;
  kind: "bind" | "unbind";
}) {
  const t = useT();
  const target = targetName(targetOf(failure.row.target, devices, groups), t);
  const clusters = failure.clusters
    .map((cluster) => clusterName(cluster, t))
    .join(", ");
  let words: string;
  if (kind === "bind") words = t("bind.partly", { target, clusters });
  else if (failure.reason === null)
    words = t("bindings.partly", { clusters, target });
  else words = t("bindings.notUnbound", { target, reason: failure.reason });
  return (
    <span
      className={cn(
        "flex items-start gap-1.5",
        failure.reason === null ? "text-warning" : "text-destructive",
      )}
    >
      <WarningCircleIcon aria-hidden className="mt-px size-4 shrink-0" />
      <span>{words}</span>
    </span>
  );
}

function Row({
  row,
  target,
  args,
  change,
  arriving,
  waits,
  endpoint,
  buttonRef,
  onUnbind,
}: {
  row: BindingRow;
  target: Target;
  args: UnbindArgs | null;
  change: "bind" | "unbind" | null;
  arriving: readonly string[];
  waits: boolean;
  endpoint: string;
  buttonRef(button: HTMLButtonElement | null): void;
  onUnbind(row: BindingRow, args: UnbindArgs, target: Target): void;
}) {
  const t = useT();
  const report = isReport(row);
  // While it changes it keeps the focus, which a disabled button would drop.
  const busy = change !== null;
  return (
    <li
      className={cn(
        "flex min-w-0 flex-col gap-2.5 px-4 py-3 transition-opacity motion-reduce:transition-none @2xl:flex-row @2xl:items-center @2xl:gap-4",
        busy && "opacity-60",
      )}
    >
      <ul
        aria-label={t("bindings.clusters")}
        className="flex min-w-0 flex-wrap gap-1.5 @2xl:flex-1"
      >
        {row.clusters.map((cluster) => {
          const onItsWay = arriving.includes(cluster);
          return (
            <li
              key={cluster}
              className={cn(
                "rounded-full border px-2 py-0.5 text-xs",
                toneClass(report ? "muted" : "info"),
                onItsWay && "inline-flex items-center gap-1 border-dashed",
              )}
            >
              {onItsWay && (
                <Spinner
                  aria-hidden
                  className="size-3 motion-reduce:animate-none"
                />
              )}
              {clusterName(cluster, t)}
              {onItsWay && (
                <span className="sr-only">{` ${t("bind.binding")}`}</span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex min-w-0 items-center gap-3 @2xl:w-md @2xl:shrink-0">
        <ArrowRightIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
        />
        <span className="sr-only">{t("bindings.toWord")}</span>
        <BindingTarget target={target} />
        {busy && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Spinner
              aria-hidden
              className="size-3 motion-reduce:animate-none"
            />
            {t(change === "bind" ? "bind.binding" : "bindings.unbinding")}
          </span>
        )}
        {args !== null && (
          <IconButton
            ref={buttonRef}
            icon={LinkBreakIcon}
            label={t("bindings.unbind", {
              endpoint,
              target: targetName(target, t),
            })}
            size="sm"
            disabled={waits && !busy}
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) onUnbind(row, args, target);
            }}
          />
        )}
      </div>
    </li>
  );
}

export function BindingTarget({ target }: { target: Target }) {
  const t = useT();
  const gone =
    (target.kind === "device" && !target.device) ||
    (target.kind === "group" && !target.group);
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <TargetGlyph target={target} />
      <div className="flex min-w-0 flex-col">
        <span
          className={cn(
            "truncate",
            target.kind === "device" && !target.device
              ? "font-mono text-xs"
              : "text-sm font-medium",
          )}
        >
          {targetName(target, t)}
        </span>
        <span
          className={cn(
            "truncate text-xs",
            gone ? "text-warning" : "text-muted-foreground",
          )}
        >
          {gone ? t("bindings.notInNetwork") : targetLine(target, t)}
        </span>
      </div>
    </div>
  );
}

function targetLine(target: Target, t: Translate): string {
  switch (target.kind) {
    case "coordinator":
      return t("bindings.reports");
    case "device":
      return endpointName(target.endpoint?.name ?? null, target.number, t);
    case "group":
      return t("bindings.groupLine", { id: target.id });
  }
}

function TargetGlyph({ target }: { target: Target }) {
  if (target.kind === "coordinator")
    return <KindTile icon={ShareNetworkIcon} size="sm" />;
  if (target.kind === "group")
    return <KindTile icon={KIND_ICON["zigbee.group"]} size="sm" />;
  return target.device ? (
    <DeviceGlyph device={target.device} />
  ) : (
    <KindTile icon={QuestionIcon} size="sm" />
  );
}
