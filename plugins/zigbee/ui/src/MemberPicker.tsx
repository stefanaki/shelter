import {
  CheckIcon,
  MagnifyingGlassIcon,
  PlugsConnectedIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import {
  Button,
  EmptyState,
  type Entity,
  ResponsiveDialog,
  Spinner,
  cn,
  stateOf,
  useEntity,
} from "@shelter/sdk";
import { type ReactNode, useId, useMemo, useRef, useState } from "react";
import { isOffline } from "./calls";
import { candidateEndpoints } from "./bindTargets";
import { useNameCollator } from "./fleet";
import {
  EndpointGlyph,
  INSET,
  PairFirst,
  PickerDevice,
  PickerEndpoints,
} from "./PickerParts";
import {
  type DeviceEndpoints,
  type Endpoint,
  byDevice,
  endpointWords,
  matchesSearch,
  modelLine,
  useMemberCandidates,
} from "./groups";
import { useT } from "./i18n";
import type { Membership } from "./membership";
import { useConnectionDevices } from "./pairing";
import { SearchField } from "./parts";
import type { GroupState } from "./types.gen";

export function MemberPicker({
  connection,
  blocked,
  group,
  membership,
  open,
  onOpenChange,
}: {
  connection: string;
  blocked: boolean;
  group: Entity;
  membership: Membership;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const t = useT();
  const [search, setSearch] = useState("");
  // The last member added here, whose call the picker says the outcome of.
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const searchField = useRef<HTMLInputElement>(null);
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setSearch("");
          setLastAdded(null);
        }
      }}
      size="fixed"
      title={t("groups.pickTitle", { name: group.name })}
      description={t("groups.pickHint")}
      initialFocus={searchField}
      footer={
        <Button onClick={() => onOpenChange(false)}>{t("devices.done")}</Button>
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <SearchField
          inputRef={searchField}
          label={t("groups.search")}
          hint={t("groups.searchHint")}
          value={search}
          onChange={setSearch}
        />
        <AddedLine member={lastAdded} membership={membership} />
        <Candidates
          connection={connection}
          blocked={blocked}
          group={group}
          membership={membership}
          search={search}
          close={() => onOpenChange(false)}
          onAdd={setLastAdded}
        />
      </div>
    </ResponsiveDialog>
  );
}

function AddedLine({
  member,
  membership,
}: {
  member: string | null;
  membership: Membership;
}) {
  return (
    <p role="status" className="min-h-4 text-xs text-muted-foreground">
      {member !== null && (
        <AddedWords member={member} membership={membership} />
      )}
    </p>
  );
}

function AddedWords({
  member,
  membership,
}: {
  member: string;
  membership: Membership;
}) {
  const t = useT();
  const name = useEntity(member)?.name ?? member;
  if (membership.failed?.member === member)
    return (
      <span className="text-destructive">{t("groups.notAdded", { name })}</span>
    );
  if (membership.changing.get(member) === "add")
    return t("groups.addingOne", { name });
  if (membership.shown.includes(member))
    return t("groups.inGroupOne", { name });
  return null;
}

function Candidates({
  connection,
  blocked,
  group,
  membership,
  search,
  close,
  onAdd,
}: {
  connection: string;
  blocked: boolean;
  group: Entity;
  membership: Membership;
  search: string;
  close(): void;
  onAdd(member: string): void;
}) {
  const t = useT();
  const collator = useNameCollator();
  const entities = useMemberCandidates(connection);
  const devices = useConnectionDevices(connection);
  const all = useMemo(
    () => byDevice(candidateEndpoints(entities, devices), collator),
    [entities, devices, collator],
  );
  const shown = all
    .map((device) => ({
      ...device,
      several: device.endpoints.length > 1,
      endpoints: device.endpoints.filter((endpoint) =>
        matchesSearch(device, endpoint, search, t),
      ),
    }))
    .filter((device) => device.endpoints.length > 0);

  if (all.length === 0)
    return (
      <PairFirst
        icon={PlugsConnectedIcon}
        title={t("groups.noCandidates")}
        hint={t("groups.noCandidatesHint")}
        close={close}
      />
    );
  if (shown.length === 0)
    return (
      <EmptyState
        icon={MagnifyingGlassIcon}
        title={t("groups.noMatch")}
        description={t("groups.noMatchHint")}
      />
    );
  const kind = stateOf<GroupState>(group)?.kind ?? null;
  return (
    <ul
      aria-label={t("groups.candidates")}
      className="flex min-w-0 flex-col gap-2"
    >
      {shown.map((device) => (
        <DeviceChoices
          key={device.key}
          device={device}
          groupKind={kind}
          membership={membership}
          blocked={blocked}
          onAdd={onAdd}
        />
      ))}
    </ul>
  );
}

function DeviceChoices({
  device,
  groupKind,
  membership,
  blocked,
  onAdd,
}: {
  device: DeviceEndpoints & {
    several: boolean;
  };
  groupKind: GroupState["kind"];
  membership: Membership;
  blocked: boolean;
  onAdd(member: string): void;
}) {
  const t = useT();
  const nameId = useId();
  const hintId = useId();
  const line = modelLine(device.device, t);
  const away = device.device ? isOffline(device.device) : false;
  return (
    <li
      aria-labelledby={nameId}
      className="flex min-w-0 flex-col rounded-lg border"
    >
      <div className="flex min-w-0 items-center gap-3 px-3 py-2.5">
        <PickerDevice
          nameId={nameId}
          glyph={
            <EndpointGlyph
              entity={device.endpoints[0]!.entity}
              device={device.device}
            />
          }
          name={device.name}
          line={line}
          warning={away ? t("groups.away") : null}
          action={
            !device.several && (
              <Choice
                endpoint={device.endpoints[0]!}
                membership={membership}
                waits={away || blocked}
                label={device.name}
                describedBy={
                  narrows(device.endpoints[0]!, groupKind) ? hintId : undefined
                }
                onAdd={onAdd}
              />
            )
          }
        >
          {!device.several && (
            <NarrowsLine
              id={hintId}
              endpoint={device.endpoints[0]!}
              groupKind={groupKind}
            />
          )}
        </PickerDevice>
      </div>
      {device.several && (
        <PickerEndpoints label={t("bind.sources", { name: device.name })}>
          {device.endpoints.map((endpoint) => (
            <EndpointRow
              key={endpoint.entity.id}
              endpoint={endpoint}
              groupKind={groupKind}
              membership={membership}
              waits={away || blocked}
              onAdd={onAdd}
            />
          ))}
        </PickerEndpoints>
      )}
    </li>
  );
}

function EndpointRow({
  endpoint,
  groupKind,
  membership,
  waits,
  onAdd,
}: {
  endpoint: Endpoint;
  groupKind: GroupState["kind"];
  membership: Membership;
  waits: boolean;
  onAdd(member: string): void;
}) {
  const t = useT();
  const hintId = useId();
  const words = endpointWords(endpoint, t) ?? endpoint.entity.name;
  return (
    <li className={cn("flex min-w-0 items-center gap-3 py-2 pr-3", INSET)}>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">{words}</span>
        <NarrowsLine id={hintId} endpoint={endpoint} groupKind={groupKind} />
      </div>
      <Choice
        endpoint={endpoint}
        membership={membership}
        waits={waits}
        label={endpoint.entity.name}
        describedBy={narrows(endpoint, groupKind) ? hintId : undefined}
        onAdd={onAdd}
      />
    </li>
  );
}

function narrows(endpoint: Endpoint, groupKind: GroupState["kind"]): boolean {
  return (
    groupKind === "light" && endpoint.entity.types.includes("zigbee.switch")
  );
}

function NarrowsLine({
  id,
  endpoint,
  groupKind,
}: {
  id: string;
  endpoint: Endpoint;
  groupKind: GroupState["kind"];
}) {
  const t = useT();
  if (!narrows(endpoint, groupKind)) return null;
  return (
    <span id={id} className="truncate text-xs text-muted-foreground">
      {t("groups.onlySwitches")}
    </span>
  );
}

function Choice({
  endpoint,
  membership,
  waits,
  label,
  describedBy,
  onAdd,
}: {
  endpoint: Endpoint;
  membership: Membership;
  waits: boolean;
  label: string;
  describedBy: string | undefined;
  onAdd(member: string): void;
}) {
  const t = useT();
  const id = endpoint.entity.id;
  const change = membership.changing.get(id) ?? null;
  const member = membership.shown.includes(id) && change !== "remove";
  const settled = change === null && !member;
  let content: ReactNode;
  let name: string;
  if (change === "add") {
    content = (
      <>
        <Spinner aria-hidden className="motion-reduce:animate-none" />
        {t("groups.adding")}
      </>
    );
    name = t("groups.addingOne", { name: label });
  } else if (member) {
    content = (
      <>
        <CheckIcon aria-hidden className="text-success" />
        {t("groups.inGroup")}
      </>
    );
    name = t("groups.inGroupOne", { name: label });
  } else {
    content = (
      <>
        <PlusIcon aria-hidden />
        {t("groups.addShort")}
      </>
    );
    name = t("groups.addOne", { name: label });
  }
  return (
    <Button
      variant={settled ? "outline" : "ghost"}
      size="sm"
      disabled={settled && waits}
      aria-disabled={!settled || undefined}
      aria-label={name}
      aria-describedby={describedBy}
      onClick={() => {
        if (!settled) return;
        membership.add(id);
        onAdd(id);
      }}
    >
      {content}
    </Button>
  );
}
