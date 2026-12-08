import {
  ArrowCircleUpIcon,
  BatteryWarningIcon,
  CellSignalXIcon,
  CpuIcon,
  FunnelSimpleIcon,
  MagnifyingGlassIcon,
  PlugsConnectedIcon,
  PlugsIcon,
  WarningIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  Badge,
  Button,
  Choices,
  DetailRouteContext,
  EmptyState,
  ErrorState,
  FOCUS_RING,
  type IconType,
  Label,
  ResponsiveDialog,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Stack,
  cn,
  useLocale,
  useMediaQuery,
  useNow,
  useOpenPage,
  usePageRoute,
} from "@shelter/sdk";
import { type ReactNode, useContext, useId, useMemo, useState } from "react";
import {
  type Attention,
  type FleetCounts,
  type FleetDevice,
  type FleetView,
  SORT_KEYS,
  countsOf,
  filterCount,
  filterFleet,
  fleetOf,
  placeOf,
  sortFleet,
  useNameCollator,
  viewOf,
  withoutFilters,
} from "./fleet";
import {
  COLUMN_NAME,
  FilterBar,
  FilterSelect,
  filtersOf,
} from "./FleetFilters";
import { FleetTable } from "./FleetTable";
import { type MessageKey, useT } from "./i18n";
import { PAIRING_PAGE, useConnectionDevices } from "./pairing";
import { RestartCard, useZigbee2mqtt } from "./RestartCard";
import { Pills, SearchField } from "./parts";
import { Notice, TONE_TEXT, type Tone } from "./surfaces";
import { firmwareMarks } from "./device";
import { DeviceCardItem, DeviceName, identityMarks } from "./DeviceIdentity";
import { AvailabilityValue } from "./FleetParts";
import { FirmwareProgress } from "./FirmwareSection";
import { DeviceLine, presenceOf } from "./presence";

export const DEVICES_PAGE = "devices";
export const TABLE_FROM = "(min-width: 1366px)";
const AGO_EVERY_MS = 30_000;

export function DevicesPage({ connection }: { connection: string }) {
  const t = useT();
  const route = usePageRoute();
  const detail = useContext(DetailRouteContext);
  const status = useZigbee2mqtt(connection);
  const devices = useConnectionDevices(connection);
  const wide = useMediaQuery(TABLE_FROM);
  const now = useNow(AGO_EVERY_MS).getTime();
  const [search, setSearch] = useState("");
  const view = useMemo(() => viewOf(route.path), [route.path]);
  const fleet = useMemo(() => fleetOf(devices), [devices]);
  const collator = useNameCollator();
  const shown = useMemo(
    () => sortFleet(filterFleet(fleet, view, search), view, collator),
    [fleet, view, search, collator],
  );
  const setView = (next: FleetView) => route.replace(placeOf(next));
  const open = (device: FleetDevice) =>
    detail.open({ entity: device.entity.id, at: null });
  const offline = status.data?.online === false;

  let list: ReactNode;
  // With no device and no status, the error says it all.
  if (fleet.length === 0)
    list = status.loading ? (
      <Loading />
    ) : status.data === null ? null : (
      <NoDevices />
    );
  else if (shown.length === 0)
    list = (
      <EmptyState
        icon={MagnifyingGlassIcon}
        title={t("bindings.noMatch")}
        description={t("devices.noMatchHint")}
        action={
          <Button
            variant="outline"
            onClick={() => {
              setSearch("");
              setView(withoutFilters(view));
            }}
          >
            {t("devices.clearAll")}
          </Button>
        }
      />
    );
  else if (wide)
    list = (
      <FleetTable
        fleet={shown}
        view={view}
        onView={setView}
        onOpen={open}
        now={now}
      />
    );
  else list = <FleetCards fleet={shown} onOpen={open} now={now} />;

  const narrowed = search.trim() !== "" || filterCount(view) > 0;
  return (
    <Stack gap={4}>
      <RestartCard connection={connection} status={status} />
      {offline && (
        <Notice
          tone="warning"
          icon={WarningIcon}
          role="status"
          title={t("devices.offline")}
        >
          {[status.data?.problem, t("devices.offlineHint")]
            .filter((line) => line != null)
            .join(" ")}
        </Notice>
      )}
      {status.error !== null && status.data === null && (
        <ErrorState
          title={t("devices.statusFailed")}
          message={status.error}
          onRetry={status.reload}
        />
      )}
      {fleet.length > 0 && (
        <>
          <FleetSummary counts={countsOf(fleet)} view={view} onView={setView} />
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="flex min-w-0 flex-1 basis-48">
              <SearchField
                label={t("devices.search")}
                hint={t("devices.searchHint")}
                value={search}
                onChange={setSearch}
              />
            </div>
            {wide ? (
              <FilterBar view={view} onView={setView} />
            ) : (
              <FilterSheet view={view} onView={setView} />
            )}
          </div>
          <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <p role="status" className="tabular-nums">
              {narrowed
                ? t("devices.shown", {
                    shown: shown.length,
                    count: fleet.length,
                  })
                : t("devices.count", { count: fleet.length })}
            </p>
            {filterCount(view) > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="-my-1 h-7 px-2 text-xs"
                aria-label={t("devices.clearFilters")}
                onClick={() => setView(withoutFilters(view))}
              >
                <XIcon aria-hidden />
                {t("devices.clear")}
              </Button>
            )}
            <p role="status" className={wide ? "sr-only" : "ml-auto"}>
              {t(view.descending ? "devices.sortedDown" : "devices.sortedUp", {
                column: t(COLUMN_NAME[view.sort]),
              })}
            </p>
          </div>
        </>
      )}
      {list}
    </Stack>
  );
}

function Loading() {
  const t = useT();
  return (
    <div
      role="status"
      aria-label={t("devices.loading")}
      className="flex flex-col gap-4"
    >
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 sm:gap-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-16 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-9 w-full max-w-sm" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

function NoDevices() {
  const t = useT();
  const openPage = useOpenPage();
  return (
    <EmptyState
      icon={PlugsConnectedIcon}
      title={t("devices.none")}
      description={t("devices.noneHint")}
      action={
        <Button onClick={() => openPage(PAIRING_PAGE, [])}>
          <PlugsConnectedIcon aria-hidden />
          {t("devices.pair")}
        </Button>
      }
    />
  );
}

function FleetCards({
  fleet,
  onOpen,
  now,
}: {
  fleet: readonly FleetDevice[];
  onOpen(device: FleetDevice): void;
  now: number;
}) {
  const t = useT();
  return (
    <ul aria-label={t("devices.list")} className="grid gap-3 sm:grid-cols-2">
      {fleet.map((device) => (
        <FleetCard
          key={device.entity.id}
          device={device}
          onOpen={onOpen}
          now={now}
        />
      ))}
    </ul>
  );
}

function FleetCard({
  device,
  onOpen,
  now,
}: {
  device: FleetDevice;
  onOpen(device: FleetDevice): void;
  now: number;
}) {
  const t = useT();
  const locale = useLocale();
  const { entity, state, firmware } = device;
  const presence = presenceOf(entity, state, now, locale, t);
  const marks = state
    ? [
        ...identityMarks(state.info, t),
        ...(firmware ? firmwareMarks(firmware, t) : []),
      ]
    : [];
  return (
    <DeviceCardItem
      onOpen={() => onOpen(device)}
      warning={!device.available}
      className="flex-col gap-3"
    >
      <div className="flex min-w-0 items-center gap-3">
        <DeviceName entity={entity} info={state?.info ?? null} size="md" />
        <span className="shrink-0 text-xs">
          <AvailabilityValue device={device} />
        </span>
      </div>
      {firmware?.kind === "updating" && <FirmwareProgress status={firmware} />}
      <Pills label={t("climate.marks")}>{marks}</Pills>
      <DeviceLine presence={presence} />
    </DeviceCardItem>
  );
}

interface Tile {
  id: string;
  icon: IconType;
  label: MessageKey;
  count: number;
  tone: Tone;
  pressed: boolean;
  toggle(view: FleetView): FleetView;
}

const ATTENTION_TILES: {
  attention: Attention;
  icon: IconType;
  label: MessageKey;
  tone: Tone;
}[] = [
  {
    attention: "battery",
    icon: BatteryWarningIcon,
    label: "devices.attentionBattery",
    tone: "warning",
  },
  {
    attention: "link",
    icon: CellSignalXIcon,
    label: "devices.attentionLink",
    tone: "warning",
  },
  {
    attention: "update",
    icon: ArrowCircleUpIcon,
    label: "devices.attentionUpdate",
    tone: "info",
  },
  {
    attention: "interview",
    icon: WarningIcon,
    label: "devices.attentionInterview",
    tone: "warning",
  },
];

function FleetSummary({
  counts,
  view,
  onView,
}: {
  counts: FleetCounts;
  view: FleetView;
  onView(view: FleetView): void;
}) {
  const t = useT();
  // A count shows its devices alone: pressed, its filter is the only one set.
  const alone = filterCount(view) === 1;
  const toggle =
    (filter: Partial<FleetView>, pressed: boolean) => (from: FleetView) =>
      pressed ? withoutFilters(from) : { ...withoutFilters(from), ...filter };
  const unavailable = alone && view.availability === "unavailable";
  const tiles: Tile[] = [
    {
      id: "all",
      icon: CpuIcon,
      label: "bind.devices",
      count: counts.all,
      tone: "muted",
      pressed: filterCount(view) === 0,
      toggle: withoutFilters,
    },
    {
      id: "unavailable",
      icon: PlugsIcon,
      label: "device.unavailable",
      count: counts.unavailable,
      tone: "warning",
      pressed: unavailable,
      toggle: toggle({ availability: "unavailable" }, unavailable),
    },
    ...ATTENTION_TILES.map(({ attention, icon, label, tone }) => {
      const pressed = alone && view.attention === attention;
      return {
        id: attention,
        icon,
        label,
        count: counts.attention[attention],
        tone,
        pressed,
        toggle: toggle({ attention }, pressed),
      };
    }),
  ];
  return (
    <ul
      aria-label={t("devices.summary")}
      className="grid grid-cols-3 gap-2 sm:grid-cols-6 sm:gap-3"
    >
      {tiles.map((tile) => (
        <li key={tile.id} className="min-w-0">
          <SummaryTile tile={tile} onPress={() => onView(tile.toggle(view))} />
        </li>
      ))}
    </ul>
  );
}

function SummaryTile({ tile, onPress }: { tile: Tile; onPress(): void }) {
  const t = useT();
  const { icon: Glyph, label, count, pressed } = tile;
  const tone = count > 0 ? tile.tone : "muted";
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={t("devices.tile", { label: t(label), count })}
      onClick={onPress}
      className={cn(
        "flex h-full w-full min-w-0 flex-col gap-1 rounded-xl border bg-card px-3 py-2.5 text-left transition-colors hover:bg-accent/50 motion-reduce:transition-none",
        pressed && "border-ring bg-accent hover:bg-accent",
        FOCUS_RING,
      )}
    >
      <span className="flex min-w-0 items-center justify-between gap-2">
        <span
          className={cn(
            "font-mono text-xl leading-none font-semibold tabular-nums",
            count > 0 && tone !== "muted" && TONE_TEXT[tone],
          )}
        >
          {count}
        </span>
        <Glyph aria-hidden className={cn("size-4 shrink-0", TONE_TEXT[tone])} />
      </span>
      <span className="text-xs leading-tight text-muted-foreground">
        {t(label)}
      </span>
    </button>
  );
}

function FilterSheet({
  view,
  onView,
}: {
  view: FleetView;
  onView(view: FleetView): void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const count = filterCount(view);
  const sortId = useId();
  const orderId = useId();
  return (
    <>
      <Button
        variant="outline"
        // Named by its word, and how many filters are set.
        aria-label={
          count === 0 ? undefined : t("devices.filtersSet", { count })
        }
        onClick={() => setOpen(true)}
      >
        <FunnelSimpleIcon aria-hidden />
        {t("devices.filters")}
        {count > 0 && (
          <Badge className="h-5 min-w-5 rounded-full px-1.5 font-mono tabular-nums">
            {count}
          </Badge>
        )}
      </Button>
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        title={t("devices.sortAndFilter")}
        footer={
          <div className="flex w-full gap-2">
            <Button
              variant="outline"
              className="flex-1"
              disabled={count === 0}
              onClick={() => onView(withoutFilters(view))}
            >
              {t("devices.clearFilters")}
            </Button>
            <Button className="flex-1" onClick={() => setOpen(false)}>
              {t("devices.done")}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={sortId}>{t("devices.sortBy")}</Label>
            <Select
              value={view.sort}
              onValueChange={(to) => {
                const sort = SORT_KEYS.find((key) => key === to);
                if (sort) onView({ ...view, sort });
              }}
            >
              <SelectTrigger id={sortId} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_KEYS.map((key) => (
                  <SelectItem key={key} value={key}>
                    {t(COLUMN_NAME[key])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <span id={orderId} className="text-sm font-medium">
              {t("devices.order")}
            </span>
            <Choices
              label={t("devices.order")}
              labelledBy={orderId}
              selected={view.descending ? "descending" : "ascending"}
              choices={[
                { id: "ascending", label: t("devices.ascending") },
                { id: "descending", label: t("devices.descending") },
              ]}
              onSelect={(id) =>
                onView({ ...view, descending: id === "descending" })
              }
            />
          </div>
          {filtersOf(t).map((filter) => (
            <FilterSelect
              key={filter.id}
              filter={filter}
              view={view}
              onView={onView}
              labelShown
            />
          ))}
        </div>
      </ResponsiveDialog>
    </>
  );
}
