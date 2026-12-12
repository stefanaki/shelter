import {
  DataHead,
  Table,
  TableBody,
  TableCell,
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
  return (
    <DataHead
      sort={!sorted ? "none" : view.descending ? "descending" : "ascending"}
      onSort={() =>
        onView({
          ...view,
          sort: column,
          descending: sorted ? !view.descending : false,
        })
      }
      // Its cells carry the ground and the rule, rounded at the box's corners, so the stuck
      // header hides the rows under it.
      className={cn(
        "border-b bg-card px-3 first:rounded-tl-xl first:pl-4 last:rounded-tr-xl last:pr-4",
        className,
      )}
    >
      {t(COLUMN_NAME[column])}
    </DataHead>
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
