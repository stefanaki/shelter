import {
  CaretDownIcon,
  CaretUpDownIcon,
  CaretUpIcon,
} from "@phosphor-icons/react";
import {
  FOCUS_RING,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from "@shelter/sdk";
import { COLUMN_NAME } from "./FleetFilters";
import {
  AvailabilityValue,
  BatteryValue,
  FirmwareValue,
  LinkValue,
  SeenValue,
  TypeValue,
} from "./FleetParts";
import { DeviceName } from "./DeviceIdentity";
import type { FleetDevice, FleetView, SortKey } from "./fleet";
import { useT } from "./i18n";

// The device's column takes the room the others leave; `max-w-0` keeps its truncated text
// from widening the table.
const WIDE = "w-full max-w-0";
const FIT = "w-px whitespace-nowrap";
// Wide enough for a firmware state in English; a longer one, as in Greek, wraps rather than
// take the room of the name.
const FIRMWARE = "w-52 min-w-52";

const COLUMNS: { key: SortKey; className: string }[] = [
  { key: "name", className: WIDE },
  { key: "type", className: FIT },
  { key: "battery", className: FIT },
  { key: "link", className: FIT },
  { key: "seen", className: FIT },
  { key: "firmware", className: FIRMWARE },
  { key: "availability", className: FIT },
];

export function FleetTable({
  fleet,
  view,
  onView,
  onOpen,
  now,
}: {
  fleet: readonly FleetDevice[];
  view: FleetView;
  onView(view: FleetView): void;
  onOpen(device: FleetDevice): void;
  now: number;
}) {
  const t = useT();
  return (
    // The header sticks to the page's scroll, not the table's own box, which the table never
    // needs from `TABLE_FROM`: so the box does not clip.
    <div className="min-w-0 rounded-xl border bg-card *:data-[slot=table-container]:overflow-visible">
      {/* Separate borders belong to the cells, so the stuck header keeps its rule. */}
      <Table
        aria-label={t("devices.list")}
        className="border-separate border-spacing-0"
      >
        <TableHeader className="sticky top-0">
          <TableRow className="hover:bg-transparent">
            {COLUMNS.map(({ key, className }) => (
              <SortHead
                key={key}
                column={key}
                view={view}
                onView={onView}
                className={className}
              />
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {fleet.map((device) => (
            <Row
              key={device.entity.id}
              device={device}
              onOpen={onOpen}
              now={now}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function SortHead({
  column,
  view,
  onView,
  className,
}: {
  column: SortKey;
  view: FleetView;
  onView(view: FleetView): void;
  className: string;
}) {
  const t = useT();
  const sorted = view.sort === column;
  const Glyph = !sorted
    ? CaretUpDownIcon
    : view.descending
      ? CaretDownIcon
      : CaretUpIcon;
  return (
    <TableHead
      aria-sort={
        sorted ? (view.descending ? "descending" : "ascending") : undefined
      }
      // Its cells carry the ground and the rule, rounded at the box's corners, so the stuck
      // header hides the rows under it.
      className={cn(
        "h-11 border-b bg-card px-3 first:rounded-tl-xl first:pl-4 last:rounded-tr-xl last:pr-4",
        className,
      )}
    >
      <button
        type="button"
        onClick={() =>
          onView({
            ...view,
            sort: column,
            descending: sorted ? !view.descending : false,
          })
        }
        className={cn(
          "-mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium tracking-wide text-muted-foreground uppercase hover:text-foreground",
          sorted && "text-foreground",
          FOCUS_RING,
        )}
      >
        {t(COLUMN_NAME[column])}
        <Glyph
          aria-hidden
          className={cn("size-3.5", !sorted && "opacity-50")}
        />
      </button>
    </TableHead>
  );
}

const CELL = "border-b px-3 py-2.5 group-last:border-b-0 first:pl-4 last:pr-4";

function Row({
  device,
  onOpen,
  now,
}: {
  device: FleetDevice;
  onOpen(device: FleetDevice): void;
  now: number;
}) {
  return (
    <TableRow
      onClick={() => onOpen(device)}
      className={cn("group cursor-pointer", !device.available && "bg-muted/30")}
    >
      <TableCell className={cn(CELL, WIDE)}>
        <DeviceName
          entity={device.entity}
          info={device.state?.info ?? null}
          size="sm"
        />
      </TableCell>
      <TableCell className={cn(CELL, FIT)}>
        <TypeValue device={device} />
      </TableCell>
      <TableCell className={cn(CELL, FIT)}>
        <BatteryValue device={device} />
      </TableCell>
      <TableCell className={cn(CELL, FIT)}>
        <LinkValue device={device} />
      </TableCell>
      <TableCell className={cn(CELL, FIT)}>
        <SeenValue device={device} now={now} />
      </TableCell>
      <TableCell className={cn(CELL, FIRMWARE, "whitespace-normal")}>
        <FirmwareValue device={device} />
      </TableCell>
      <TableCell className={cn(CELL, FIT)}>
        <AvailabilityValue device={device} />
      </TableCell>
    </TableRow>
  );
}
