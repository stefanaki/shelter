import {
  ArrowsOutSimpleIcon,
  BatteryMediumIcon,
  LinkIcon,
  LinkSimpleIcon,
  QuestionIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import {
  Button,
  ConfirmDialog,
  DetailRouteContext,
  EmptyState,
  type Entity,
  IconButton,
  type Locale,
  PageHeader,
  stateOf,
  useLocale,
} from "@shelter/sdk";
import { useContext, useId, useMemo, useState } from "react";
import {
  BINDINGS,
  type BindingRow,
  type Target,
  type UnbindArgs,
  bindingEndpoints,
  clusterList,
  groupsById,
  targetName,
  useFocusAfterUnbind,
} from "./bindings";
import { BindForm } from "./BindForm";
import { useBindingChanges } from "./bindingChanges";
import { sendingEndpoints } from "./bindTargets";
import { isOffline, zigbee } from "./calls";
import { EndpointBindings } from "./EndpointBindings";
import { endpointName, modelLine } from "./groups";
import { type Translate, useT } from "./i18n";
import { isBatteryPowered } from "./presence";
import { Notice } from "./surfaces";
import type { DeviceState } from "./types.gen";

interface Asked {
  row: BindingRow;
  args: UnbindArgs;
  target: Target;
}

export function DeviceBindings({
  connection,
  address,
  device,
  devices,
  groups,
  offline,
}: {
  connection: string;
  address: string;
  device: Entity | undefined;
  devices: ReadonlyMap<string, Entity>;
  groups: readonly Entity[];
  offline: string | null;
}) {
  const t = useT();
  const detail = useContext(DetailRouteContext);
  const state = stateOf<DeviceState>(device);
  const name = device?.name ?? address;
  const [binding, setBinding] = useState(false);
  const sends = state !== null && sendingEndpoints(state).length > 0;
  const bindWaitsId = useId();
  const bindWaits =
    offline ??
    (device !== undefined && isOffline(device)
      ? t("bindings.away", { name })
      : null);
  const header = (
    <PageHeader
      crumbs={[
        { label: t("device.bindings"), path: [BINDINGS] },
        { label: name, path: [BINDINGS, address] },
      ]}
      back={[BINDINGS]}
      title={name}
      description={[modelLine(device, t), address]
        .filter((part) => part !== null)
        .join(" · ")}
      actions={
        device && (
          <>
            {sends && (
              // While it waits it keeps the focus the form gives back as it closes, which a
              // disabled button would drop.
              <>
                <Button
                  aria-label={t("bind.openLabel", { name })}
                  aria-disabled={bindWaits !== null || undefined}
                  aria-describedby={
                    bindWaits === null ? undefined : bindWaitsId
                  }
                  className="aria-disabled:opacity-50"
                  onClick={() => {
                    if (bindWaits === null) setBinding(true);
                  }}
                >
                  <LinkIcon aria-hidden />
                  {t("bind.confirm")}
                </Button>
                <span id={bindWaitsId} className="sr-only">
                  {bindWaits}
                </span>
              </>
            )}
            <IconButton
              icon={ArrowsOutSimpleIcon}
              label={t("bindings.openDevice")}
              variant="outline"
              onClick={() => detail.open({ entity: device.id, at: null })}
            />
          </>
        )
      }
    />
  );
  // The address is found in a device's state, so a device without one is not found either.
  if (!device || !state)
    return (
      <div className="flex max-w-4xl min-w-0 flex-col gap-4">
        {header}
        <EmptyState
          icon={QuestionIcon}
          title={t("bindings.gone")}
          description={t("bindings.goneHint")}
        />
      </div>
    );
  return (
    <div className="flex max-w-4xl min-w-0 flex-col gap-4">
      {header}
      <Bindings
        connection={connection}
        device={device}
        state={state}
        devices={devices}
        groups={groups}
        offline={offline}
        binding={binding}
        onBindingChange={setBinding}
      />
    </div>
  );
}

function Bindings({
  connection,
  device,
  state,
  devices,
  groups,
  offline,
  binding,
  onBindingChange,
}: {
  connection: string;
  device: Entity;
  state: DeviceState;
  devices: ReadonlyMap<string, Entity>;
  groups: readonly Entity[];
  offline: string | null;
  binding: boolean;
  onBindingChange(open: boolean): void;
}) {
  const t = useT();
  const byGroupId = useMemo(() => groupsById(groups), [groups]);
  const unbinding = useBindingChanges("unbind", state.endpoints);
  const binds = useBindingChanges("bind", state.endpoints);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [confirming, setConfirming] = useState(false);
  const away = isOffline(device);
  const sleepy = isBatteryPowered(state.info);
  const endpoints = bindingEndpoints(state);
  const locale = useLocale();
  const focus = useFocusAfterUnbind(state, unbinding.failed?.row ?? null);

  const sourceWords = (row: BindingRow) => {
    const endpoint = endpoints.find((e) => e.endpoint === row.endpoint);
    return endpoints.length > 1 && endpoint
      ? t("bindings.sourceEndpoint", {
          device: device.name,
          endpoint: endpointName(endpoint.name, endpoint.endpoint, t),
        })
      : device.name;
  };

  if (endpoints.length === 0)
    return (
      <EmptyState
        icon={LinkSimpleIcon}
        title={t("bindings.sendsNothing")}
        description={t("bindings.sendsNothingHint")}
      />
    );
  return (
    <>
      {away ? (
        <Notice
          tone="warning"
          icon={WarningIcon}
          title={t("bindings.away", { name: device.name })}
        >
          {t("bindings.awayHint")}
        </Notice>
      ) : sleepy ? (
        <Notice
          tone="info"
          icon={BatteryMediumIcon}
          title={t("bindings.sleepy", { name: device.name })}
        >
          {t("bindings.sleepyHint")}
        </Notice>
      ) : null}
      <div className="flex min-w-0 flex-col divide-y rounded-xl border bg-card text-card-foreground">
        {endpoints.map((endpoint) => (
          <EndpointBindings
            key={endpoint.endpoint}
            device={device}
            endpoint={endpoint}
            devices={devices}
            groups={byGroupId}
            unbinding={unbinding}
            binding={binds}
            waits={offline !== null || away}
            focus={focus}
            onUnbind={(row, args, target) => {
              setAsked({ row, args, target });
              setConfirming(true);
            }}
          />
        ))}
      </div>
      {asked && (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={t("bindings.unbindTitle", {
            target: targetName(asked.target, t),
          })}
          description={unbindWords(
            asked,
            sourceWords(asked.row),
            sleepy ? device.name : null,
            t,
            locale,
          )}
          operations={zigbee}
          target={connection}
          op="zigbee.unbind"
          args={asked.args}
          confirmText={t("bindings.unbindConfirm")}
          destructive
          onCall={(call) => {
            focus.leaving(asked.row);
            unbinding.start(asked.row, call);
          }}
        />
      )}
      <BindForm
        connection={connection}
        device={device}
        state={state}
        groups={groups}
        waits={
          offline ?? (away ? t("bindings.away", { name: device.name }) : null)
        }
        open={binding}
        onOpenChange={onBindingChange}
        onCall={binds.start}
      />
    </>
  );
}

function unbindWords(
  asked: Asked,
  source: string,
  sleepy: string | null,
  t: Translate,
  locale: Locale,
): string {
  const clusters = clusterList(asked.args.clusters, t, locale);
  const target = targetName(asked.target, t);
  return [
    t(
      asked.target.kind === "group"
        ? "bindings.unbindGroupText"
        : "bindings.unbindText",
      { source, clusters, target },
    ),
    sleepy === null ? null : t("bindings.unbindSleepy", { name: sleepy }),
  ]
    .filter((line) => line !== null)
    .join(" ");
}
