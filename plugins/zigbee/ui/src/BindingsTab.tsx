import {
  Button,
  EmptyState,
  type Entity,
  Skeleton,
  stateOf,
  useOpenPage,
  usePageRoute,
} from "@shelter/sdk";
import { type ReactNode, useMemo, useState } from "react";
import {
  BINDINGS,
  bindingEndpoints,
  bindingSummary,
  controlCount,
  devicesByAddress,
  groupsById,
} from "./bindings";
import { DeviceBindings } from "./DeviceBindings";
import { matchesWords, modelLine, useConnectionGroups } from "./groups";
import { useT } from "./i18n";
import { PAIRING_PAGE, useConnectionDevices } from "./pairing";
import type { Read } from "./readings";
import { SearchField, TabBar } from "./parts";
import type { DeviceState, Status } from "./types.gen";
import {
  CaretRightIcon,
  LinkSimpleIcon,
  MagnifyingGlassIcon,
  PlugsConnectedIcon,
} from "@phosphor-icons/react";
import { isOffline } from "./calls";
import { DeviceCardItem, DeviceName } from "./DeviceIdentity";
import { useNameCollator } from "./fleet";

export function BindingsTab({
  connection,
  status,
  tabs,
}: {
  connection: string;
  status: Read<Status>;
  tabs: ReactNode;
}) {
  const t = useT();
  const route = usePageRoute();
  const devices = useConnectionDevices(connection);
  const groups = useConnectionGroups(connection);
  const byAddress = useMemo(() => devicesByAddress(devices), [devices]);
  const chosen = route.path[1] ?? null;
  let offline: string | null = null;
  if (status.data?.online === false)
    offline =
      status.data.problem === null
        ? t("devices.offline")
        : t("bindings.offline", { problem: status.data.problem });
  const count = devices.reduce((sum, device) => {
    const state = stateOf<DeviceState>(device);
    return state ? sum + controlCount(state) : sum;
  }, 0);

  let body: ReactNode;
  if (devices.length === 0 && status.loading) body = <Loading />;
  // With no device and no status, the error says it all.
  else if (devices.length === 0 && status.data === null) body = null;
  else if (chosen !== null)
    body = (
      <DeviceBindings
        key={chosen}
        connection={connection}
        address={chosen}
        device={byAddress.get(chosen)}
        devices={byAddress}
        groups={groups}
        offline={offline}
      />
    );
  else
    body = (
      <BindingSources
        devices={devices}
        groups={groups}
        choose={(address) => route.navigate([BINDINGS, address])}
      />
    );

  return (
    <>
      <TabBar tabs={tabs}>
        {devices.length > 0 && (
          <p className="text-sm text-muted-foreground tabular-nums">
            {count === 0
              ? t("bindings.none")
              : t(count === 1 ? "bindings.countOne" : "bindings.count", {
                  count,
                })}
          </p>
        )}
      </TabBar>
      {body}
    </>
  );
}

function Loading() {
  const t = useT();
  return (
    <div
      role="status"
      aria-label={t("bindings.loading")}
      className="flex flex-col gap-4"
    >
      <Skeleton className="h-9 w-full max-w-md" />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-20 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

function BindingSources({
  devices,
  groups,
  choose,
}: {
  devices: readonly Entity[];
  groups: readonly Entity[];
  choose(address: string): void;
}) {
  const t = useT();
  const openPage = useOpenPage();
  const collator = useNameCollator();
  const [search, setSearch] = useState("");
  const byAddress = useMemo(() => devicesByAddress(devices), [devices]);
  const byGroupId = useMemo(() => groupsById(groups), [groups]);
  const sources = useMemo(
    () =>
      devices
        .flatMap((device) => {
          const state = stateOf<DeviceState>(device);
          return state !== null && bindingEndpoints(state).length > 0
            ? [{ device, state }]
            : [];
        })
        .sort((a, b) => collator.compare(a.device.name, b.device.name)),
    [devices, collator],
  );
  const shown = sources.filter(({ device, state }) =>
    matchesWords(
      [device.name, modelLine(device, t), state.info.ieee_address],
      search,
    ),
  );

  if (sources.length === 0)
    return (
      <EmptyState
        icon={LinkSimpleIcon}
        title={t("bindings.noSources")}
        description={t("bindings.noSourcesHint")}
        action={
          <Button variant="outline" onClick={() => openPage(PAIRING_PAGE, [])}>
            <PlugsConnectedIcon aria-hidden />
            {t("devices.pair")}
          </Button>
        }
      />
    );
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="max-w-prose text-sm text-muted-foreground">
        {t("bindings.about")}
      </p>
      <div className="flex max-w-md min-w-0">
        <SearchField
          label={t("bindings.search")}
          hint={t("bindings.searchHint")}
          value={search}
          onChange={setSearch}
        />
      </div>
      {shown.length === 0 ? (
        <EmptyState
          icon={MagnifyingGlassIcon}
          title={t("bindings.noMatch")}
          description={t("bindings.noMatchHint")}
        />
      ) : (
        <ul
          aria-label={t("bindings.sources")}
          className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3"
        >
          {shown.map(({ device, state }) => (
            <Source
              key={device.id}
              device={device}
              state={state}
              summary={bindingSummary(state, byAddress, byGroupId, t)}
              choose={choose}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function Source({
  device,
  state,
  summary,
  choose,
}: {
  device: Entity;
  state: DeviceState;
  summary: string;
  choose(address: string): void;
}) {
  const t = useT();
  return (
    <DeviceCardItem
      onOpen={() => choose(state.info.ieee_address)}
      className="items-center gap-3"
    >
      <DeviceName
        entity={device}
        info={state.info}
        size="md"
        line={isOffline(device) ? t("device.unavailable") : undefined}
      >
        {summary}
      </DeviceName>
      <CaretRightIcon
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground"
      />
    </DeviceCardItem>
  );
}
