import {
  CaretRightIcon,
  CheckIcon,
  MagnifyingGlassIcon,
  PlugsConnectedIcon,
} from "@phosphor-icons/react";
import { EmptyState, type Entity, cn, stateOf } from "@shelter/sdk";
import { type ReactNode, type Ref, useId } from "react";
import { clusterName } from "./bindings";
import {
  type BindChoice,
  type DeviceChoices,
  choiceKey,
  choiceMatches,
  targetWords,
} from "./bindTargets";
import { isOffline } from "./calls";
import { KindTile } from "./DeviceIdentity";
import {
  DeviceGlyph,
  INSET,
  PICK_ROW,
  PairFirst,
  PickerDevice,
  PickerEndpoints,
} from "./PickerParts";
import { endpointName, modelLine } from "./groups";
import { type Translate, useT } from "./i18n";
import { KIND_ICON } from "./kinds";
import { SearchField } from "./parts";
import type { GroupState } from "./types.gen";

export function BindPicker({
  groups,
  devices,
  search,
  onSearch,
  chosen,
  onChoose,
  searchRef,
  close,
}: {
  groups: readonly BindChoice[];
  devices: readonly DeviceChoices[];
  search: string;
  onSearch(search: string): void;
  chosen: string | null;
  onChoose(choice: BindChoice): void;
  searchRef: Ref<HTMLInputElement>;
  close(): void;
}) {
  const t = useT();
  if (groups.length === 0 && devices.length === 0)
    return (
      <PairFirst
        icon={PlugsConnectedIcon}
        title={t("bind.noTargets")}
        hint={t("bind.noTargetsHint")}
        close={close}
      />
    );
  const groupsShown = groups.filter((choice) =>
    choiceMatches(choice, search, t),
  );
  const devicesShown = devices
    .map((device) => ({
      ...device,
      choices: device.choices.filter((choice) =>
        choiceMatches(choice, search, t),
      ),
    }))
    .filter((device) => device.choices.length > 0);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        <SearchField
          inputRef={searchRef}
          label={t("bind.search")}
          hint={t("bind.searchHint")}
          value={search}
          onChange={onSearch}
        />
        <p className="text-xs text-muted-foreground">{t("bind.targetsHint")}</p>
      </div>
      {groupsShown.length === 0 && devicesShown.length === 0 ? (
        <EmptyState
          icon={MagnifyingGlassIcon}
          title={t("bind.noMatch")}
          description={t("bind.noMatchHint")}
        />
      ) : (
        <div
          role="group"
          aria-label={t("bind.targets")}
          className="flex min-w-0 flex-col gap-5"
        >
          {groupsShown.length > 0 && (
            <Part title={t("bind.groups")}>
              {groupsShown.map((choice) => (
                <li key={choiceKey(choice)} className="flex min-w-0">
                  <ChoiceButton
                    choice={choice}
                    chosen={chosen === choiceKey(choice)}
                    onChoose={onChoose}
                    className="rounded-lg border"
                  />
                </li>
              ))}
            </Part>
          )}
          {devicesShown.length > 0 && (
            <Part title={t("bind.devices")}>
              {devicesShown.map((device) => (
                <DeviceRows
                  key={device.device.id}
                  device={device}
                  chosen={chosen}
                  onChoose={onChoose}
                />
              ))}
            </Part>
          )}
        </div>
      )}
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-2">
      <h3
        id={titleId}
        className="text-xs font-medium tracking-wide text-muted-foreground uppercase"
      >
        {title}
      </h3>
      <ul aria-labelledby={titleId} className="flex min-w-0 flex-col gap-2">
        {children}
      </ul>
    </section>
  );
}

function DeviceRows({
  device,
  chosen,
  onChoose,
}: {
  device: DeviceChoices;
  chosen: string | null;
  onChoose(choice: BindChoice): void;
}) {
  const t = useT();
  const nameId = useId();
  const only = device.choices[0]!;
  if (device.choices.length === 1 && only.kind === "device" && !only.several)
    return (
      <li className="flex min-w-0">
        <ChoiceButton
          choice={only}
          chosen={chosen === choiceKey(only)}
          onChoose={onChoose}
          className="rounded-lg border"
        />
      </li>
    );
  return (
    <li
      aria-labelledby={nameId}
      className="flex min-w-0 flex-col rounded-lg border"
    >
      <div className="flex min-w-0 items-center gap-3 px-3 py-2.5">
        <PickerDevice
          nameId={nameId}
          glyph={<DeviceGlyph device={device.device} />}
          name={device.device.name}
          line={modelLine(device.device, t)}
          warning={unavailable(device.device, t)}
        />
      </div>
      <PickerEndpoints label={t("bind.sources", { name: device.device.name })}>
        {device.choices.map((choice) => (
          <li key={choiceKey(choice)} className="flex min-w-0">
            <ChoiceButton
              choice={choice}
              chosen={chosen === choiceKey(choice)}
              onChoose={onChoose}
              endpointOnly
            />
          </li>
        ))}
      </PickerEndpoints>
    </li>
  );
}

function unavailable(device: Entity, t: Translate): string | null {
  return isOffline(device) ? t("device.unavailable") : null;
}

function ChoiceButton({
  choice,
  chosen,
  onChoose,
  endpointOnly = false,
  className,
}: {
  choice: BindChoice;
  chosen: boolean;
  onChoose(choice: BindChoice): void;
  endpointOnly?: boolean;
  className?: string;
}) {
  const t = useT();
  const sharesId = useId();
  const boundId = useId();
  const names = (clusters: readonly string[]) =>
    clusters.map((cluster) => clusterName(cluster, t)).join(" · ");
  let bound: string | null = null;
  if (choice.bound.length === choice.shared.length) bound = t("bind.allBound");
  else if (choice.bound.length > 0)
    bound = t("bind.someBound", { clusters: names(choice.bound) });
  const sharesLine = (
    <>
      <span id={sharesId} className="truncate text-xs text-muted-foreground">
        {t("bind.shares", { clusters: names(choice.shared) })}
      </span>
      {bound !== null && (
        <span id={boundId} className="truncate text-xs text-muted-foreground">
          {bound}
        </span>
      )}
    </>
  );
  return (
    <button
      type="button"
      aria-label={t("bind.toOne", { target: targetWords(choice, t) })}
      aria-describedby={bound === null ? sharesId : `${sharesId} ${boundId}`}
      aria-current={chosen || undefined}
      onClick={() => onChoose(choice)}
      className={cn(
        PICK_ROW,
        endpointOnly && INSET,
        chosen && "bg-muted/50",
        className,
      )}
    >
      {endpointOnly && choice.kind === "device" ? (
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm">
            {endpointName(choice.endpoint.name, choice.endpoint.endpoint, t)}
          </span>
          {sharesLine}
        </div>
      ) : (
        <PickerDevice
          glyph={<ChoiceGlyph choice={choice} />}
          name={
            choice.kind === "group" ? choice.group.name : choice.device.name
          }
          line={
            choice.kind === "group"
              ? groupLine(choice.group, t)
              : modelLine(choice.device, t)
          }
          warning={
            choice.kind === "group" ? null : unavailable(choice.device, t)
          }
        >
          {sharesLine}
        </PickerDevice>
      )}
      {chosen ? (
        <CheckIcon aria-hidden className="size-4 shrink-0 text-primary" />
      ) : (
        <CaretRightIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
        />
      )}
    </button>
  );
}

/** A group by what it is and how many it holds, never its Zigbee ID (U24). */
export function groupLine(group: Entity, t: Translate): string {
  const count = stateOf<GroupState>(group)?.members.length ?? 0;
  return [
    t("bindings.groupLine"),
    count === 0
      ? t("groups.empty")
      : t(count === 1 ? "groups.membersOne" : "groups.members", { count }),
  ].join(" · ");
}

function ChoiceGlyph({ choice }: { choice: BindChoice }) {
  return choice.kind === "group" ? (
    <KindTile icon={KIND_ICON["zigbee.group"]} size="sm" />
  ) : (
    <DeviceGlyph device={choice.device} />
  );
}
