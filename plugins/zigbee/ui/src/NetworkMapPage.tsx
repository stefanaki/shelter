import { ArrowsClockwiseIcon, GraphIcon } from "@phosphor-icons/react";
import {
  Button,
  DetailRouteContext,
  EmptyState,
  type Entity,
  ErrorState,
  GraphView,
  List,
  ListRow,
  Section,
  Skeleton,
  Stack,
  Tabs,
  TabsList,
  TabsTrigger,
  cn,
  formatAgo,
  radiusOf,
  useEntities,
  useLocale,
  useNow,
  usePageRoute,
  stateOf,
} from "@shelter/sdk";
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type MessageKey, useT } from "./i18n";
import {
  DOT,
  type Health,
  MeshInfo,
  MeshNode,
  QUALITY_TEXT,
  healthOf,
  roleWord,
} from "./MeshNode";
import {
  type Mesh,
  type Point,
  ROLES,
  type Role,
  meshGraph,
  readMesh,
} from "./mesh";
import { RestartCard, useZigbee2mqtt } from "./RestartCard";
import { RunProgress } from "./RunProgress";
import type { DeviceState, MapNode, NetworkMap } from "./types.gen";
import { useNameCollator } from "./fleet";
import { reasonOf, zigbee } from "./calls";
import { LINK_WORD, linkRating } from "./presence";

const LIST = "list";
const COORDINATOR = "Coordinator";
const AGO_EVERY_MS = 30_000;

export function NetworkMapPage({ connection }: { connection: string }) {
  const t = useT();
  const route = usePageRoute();
  const detail = useContext(DetailRouteContext);
  const scan = useNetworkScan(connection);
  const status = useZigbee2mqtt(connection);
  const devices = useEntities(
    useMemo(() => ({ connection, type: "zigbee.device" }), [connection]),
  );
  const byId = useMemo(
    () => new Map(devices.map((device) => [device.id, device])),
    [devices],
  );
  const entityOf = useCallback(
    (node: MapNode): Entity | undefined =>
      node.entity === null ? undefined : byId.get(node.entity),
    [byId],
  );
  // A node the hub knows no device of is named as such: Zigbee2MQTT names it by its
  // address, which shows in its facts.
  const nameOf = useCallback(
    (node: MapNode) =>
      entityOf(node)?.name ??
      (node.entity === null && node.type !== COORDINATOR
        ? t("map.unknown")
        : node.name),
    [entityOf, t],
  );
  const { map } = scan;
  const mesh = useMemo(() => map && readMesh(map, nameOf), [map, nameOf]);
  const collator = useNameCollator();
  const unreached = useMemo(() => {
    if (!map) return [];
    const reached = new Set(map.nodes.map((node) => node.entity));
    return devices
      .filter((device) => !reached.has(device.id))
      .sort((a, b) => collator.compare(a.name, b.name));
  }, [map, devices, collator]);
  const openDevice = (entity: string) => detail.open({ entity, at: null });
  const list = route.path[0] === LIST;
  const scanning = scan.since !== null;
  const open = (point: Point) => {
    const entity = point.node.entity;
    if (entity !== null && byId.has(entity)) detail.open({ entity, at: null });
  };

  let body: ReactNode;
  if (scan.loading) body = <Skeleton className="h-96 w-full rounded-lg" />;
  else if (!mesh)
    body = scanning ? (
      <Skeleton className="h-96 w-full rounded-lg" />
    ) : scan.scanError ? null : scan.loadError ? (
      <div>
        <Button onClick={scan.scan}>
          <ArrowsClockwiseIcon aria-hidden />
          {t("map.scan")}
        </Button>
      </div>
    ) : (
      <EmptyState
        icon={GraphIcon}
        title={t("map.none")}
        description={t("map.noneHint")}
        action={
          <Button onClick={scan.scan}>
            <ArrowsClockwiseIcon aria-hidden />
            {t("map.scan")}
          </Button>
        }
      />
    );
  else if (list)
    body = (
      <Stack gap={6}>
        <MeshList mesh={mesh} entityOf={entityOf} nameOf={nameOf} open={open} />
        <Unreached devices={unreached} open={openDevice} />
      </Stack>
    );
  else
    body = (
      <div
        className={cn(
          "grid min-w-0 gap-6",
          unreached.length > 0 && "lg:grid-cols-[minmax(0,1fr)_18rem]",
        )}
      >
        <MeshGraph
          mesh={mesh}
          entityOf={entityOf}
          nameOf={nameOf}
          open={open}
        />
        <Unreached devices={unreached} open={openDevice} />
      </div>
    );

  return (
    <Stack gap={4}>
      <RestartCard connection={connection} status={status} />
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
        <Summary mesh={mesh} scannedAt={map?.scanned_at ?? null} />
        <div className="flex shrink-0 items-center gap-2">
          <Tabs
            value={list ? LIST : "graph"}
            onValueChange={(to) => route.replace(to === LIST ? [LIST] : [])}
          >
            <TabsList aria-label={t("map.views")}>
              <TabsTrigger value="graph">{t("map.graph")}</TabsTrigger>
              <TabsTrigger value={LIST}>{t("map.list")}</TabsTrigger>
            </TabsList>
          </Tabs>
          {mesh ? (
            <Button variant="outline" disabled={scanning} onClick={scan.scan}>
              <ArrowsClockwiseIcon aria-hidden />
              {t("map.scanAgain")}
            </Button>
          ) : null}
        </div>
      </div>
      {scan.since !== null ? (
        <RunProgress
          title={t("map.scanning")}
          since={scan.since}
          limit={SCAN_LIMIT_S}
          hint={t("map.scanningHint")}
          action={
            <Button variant="outline" size="sm" onClick={scan.stop}>
              {t("map.stop")}
            </Button>
          }
        />
      ) : null}
      {scan.loadError && !scanning ? (
        <ErrorState title={t("map.loadFailed")} message={scan.loadError} />
      ) : null}
      {scan.scanError && !scanning ? (
        <ErrorState
          title={t("map.failed")}
          message={scan.scanError}
          onRetry={scan.scan}
        />
      ) : null}
      {body}
    </Stack>
  );
}

function Summary({
  mesh,
  scannedAt,
}: {
  mesh: Mesh | null;
  scannedAt: number | null;
}) {
  const t = useT();
  const locale = useLocale();
  const now = useNow(AGO_EVERY_MS).getTime();
  if (!mesh || scannedAt === null)
    return (
      <p className="max-w-prose text-sm text-muted-foreground">
        {t("map.about")}
      </p>
    );
  const { counts } = mesh;
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <p className="text-sm font-medium tabular-nums">
        {[
          t("map.countRouters", { count: counts.router }),
          t("map.countEnd", { count: counts.end }),
        ].join(" · ")}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("map.scanned", { when: formatAgo(scannedAt, locale, now) })}
      </p>
    </div>
  );
}

interface ShownProps {
  mesh: Mesh;
  entityOf(node: MapNode): Entity | undefined;
  nameOf(node: MapNode): string;
  open(point: Point): void;
}

function MeshGraph({ mesh, entityOf, nameOf, open }: ShownProps) {
  const t = useT();
  const nodes = new Map(
    mesh.points.map((point) => [point.node.ieee_address, point.node]),
  );
  const neighbourName = (ieee: string) => {
    const node = nodes.get(ieee);
    return node ? nameOf(node) : ieee;
  };
  const graph = useMemo(
    () =>
      meshGraph(mesh, (point) =>
        point.role === "coordinator"
          ? nameOf(point.node)
          : t("map.nodeLabel", {
              name: nameOf(point.node),
              role: roleWord(point.role, t),
            }),
      ),
    [mesh, nameOf, t],
  );
  const alone = mesh.counts.router + mesh.counts.end === 0;
  return (
    <Stack gap={2}>
      {alone ? (
        <p className="text-sm text-muted-foreground">{t("map.alone")}</p>
      ) : null}
      {/* The legend is in the view's frame, under the graph, so it never covers a node. */}
      <div className="flex h-128 flex-col overflow-hidden rounded-lg border md:h-160">
        <GraphView
          label={t("map.label")}
          nodes={graph.nodes}
          links={graph.links}
          view={(node, state) => (
            <MeshNode
              point={node.data}
              entity={entityOf(node.data.node)}
              name={nameOf(node.data.node)}
              state={state}
              radius={radiusOf(node)}
            />
          )}
          info={(node) => (
            <MeshInfo
              point={node.data}
              entity={entityOf(node.data.node)}
              name={nameOf(node.data.node)}
              nameOf={neighbourName}
            />
          )}
          onNodeClick={(node) => open(node.data)}
          phoneFit="start"
        />
        <MeshLegend className="border-t bg-card px-3 py-2" />
      </div>
    </Stack>
  );
}

/** The devices the scan did not reach: on no route the coordinator learnt of, so not on
 * the map (Z6). A sleeping end device often misses a scan. */
function Unreached({
  devices,
  open,
}: {
  devices: readonly Entity[];
  open(entity: string): void;
}) {
  const t = useT();
  const locale = useLocale();
  const now = useNow(AGO_EVERY_MS).getTime();
  if (devices.length === 0) return null;
  const title = t("map.missing", { count: devices.length });
  return (
    <Section title={title}>
      <p className="text-sm text-muted-foreground">{t("map.missingHint")}</p>
      <List label={title}>
        {devices.map((device) => {
          const seen = stateOf<DeviceState>(device)?.last_seen ?? null;
          return (
            <ListRow
              key={device.id}
              title={device.name}
              meta={
                device.state?.status === "offline"
                  ? t("device.unavailable")
                  : seen !== null
                    ? t("map.seen", { when: formatAgo(seen, locale, now) })
                    : t("map.notSeen")
              }
              onOpen={() => open(device.id)}
            />
          );
        })}
      </List>
    </Section>
  );
}

const SCAN_LIMIT_S = 120;

interface NetworkScan {
  map: NetworkMap | null;
  loading: boolean;
  since: number | null;
  scanError: string | null;
  loadError: string | null;
  scan(): void;
  stop(): void;
}

function useNetworkScan(connection: string): NetworkScan {
  const last = zigbee.useQuery(connection, "zigbee.last_network_map", {});
  const [scanned, setScanned] = useState<NetworkMap | null>(null);
  const [since, setSince] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Each scan's number; an answer to any but the newest is dropped.
  const newest = useRef(0);
  useEffect(
    () => () => {
      newest.current += 1;
    },
    [],
  );

  const scan = () => {
    newest.current += 1;
    const mine = newest.current;
    setSince(Date.now());
    setError(null);
    zigbee.query(connection, "zigbee.network_map", {}).then(
      (map) => {
        if (mine !== newest.current) return;
        setScanned(map);
        setSince(null);
      },
      (err: unknown) => {
        if (mine !== newest.current) return;
        setError(reasonOf(err));
        setSince(null);
      },
    );
  };
  const stop = () => {
    newest.current += 1;
    setSince(null);
  };

  const map = scanned ?? last.data;
  return {
    map,
    loading: last.loading && scanned === null,
    since,
    scanError: error,
    loadError: map === null ? last.error : null,
    scan,
    stop,
  };
}

const SHAPE: Record<Role, string> = {
  coordinator: "h-3.5 w-5 rounded-sm border-2 border-primary",
  router: "h-3.5 w-5 rounded-sm border border-foreground/60",
  end: "h-3 w-5 rounded-full border border-foreground/60",
};

const DOTS: readonly { health: Health; key: MessageKey }[] = [
  { health: "ok", key: "map.answered" },
  { health: "unanswered", key: "map.unanswered" },
  { health: "offline", key: "device.unavailable" },
];

const LINES = [
  { key: "map.good", line: "border-t-3 border-success" },
  { key: "map.fair", line: "border-t-2 border-warning" },
  { key: "map.weak", line: "border-t-2 border-dashed border-destructive" },
] as const;

function MeshLegend({ className }: { className?: string }) {
  const t = useT();
  return (
    <div
      role="group"
      aria-label={t("map.legend")}
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground",
        className,
      )}
    >
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {ROLES.map((role) => (
          <li key={role} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("shrink-0 bg-card", SHAPE[role])} />
            {roleWord(role, t)}
          </li>
        ))}
      </ul>
      <ul
        aria-label={t("map.state")}
        className="flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        {DOTS.map(({ health, key }) => (
          <li key={health} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className={cn("size-2 shrink-0 rounded-full", DOT[health])}
            />
            {t(key)}
          </li>
        ))}
      </ul>
      <ul
        aria-label={t("device.link")}
        className="flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        {LINES.map(({ key, line }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("w-6 shrink-0", line)} />
            {t(key)}
          </li>
        ))}
      </ul>
    </div>
  );
}

const TITLE = {
  coordinator: "bindings.coordinator",
  router: "map.routers",
  end: "map.endDevices",
} as const satisfies Record<Role, string>;

function MeshList({
  mesh,
  entityOf,
  nameOf,
  open,
}: {
  mesh: Mesh;
  entityOf(node: MapNode): Entity | undefined;
  nameOf(node: MapNode): string;
  open(point: Point): void;
}) {
  const t = useT();
  const names = new Map(
    mesh.points.map((point) => [point.node.ieee_address, nameOf(point.node)]),
  );
  return (
    <div className="flex flex-col gap-6">
      {ROLES.map((role) => {
        const points = mesh.points.filter((point) => point.role === role);
        if (points.length === 0) return null;
        const title = `${t(TITLE[role])}: ${points.length}`;
        return (
          <Section key={role} title={title}>
            <List label={title}>
              {points.map((point) => (
                <Row
                  key={point.node.ieee_address}
                  point={point}
                  entity={entityOf(point.node)}
                  name={nameOf(point.node)}
                  neighbourName={(ieee) => names.get(ieee) ?? ieee}
                  open={open}
                />
              ))}
            </List>
          </Section>
        );
      })}
    </div>
  );
}

function Row({
  point,
  entity,
  name,
  neighbourName,
  open,
}: {
  point: Point;
  entity: Entity | undefined;
  name: string;
  neighbourName(ieee: string): string;
  open(point: Point): void;
}) {
  const t = useT();
  const health = healthOf(point, entity);
  const where =
    point.hops === null
      ? t("map.unreached")
      : point.role === "coordinator"
        ? null
        : t("map.hops", { hops: point.hops });
  const neighbours =
    point.neighbours.length === 0
      ? t("map.noLinks")
      : point.neighbours
          .map((n) => `${neighbourName(n.ieee)} ${n.quality}`)
          .join(" · ");
  const notes = [
    where,
    health === "unanswered" ? t("map.unanswered") : null,
    health === "offline" ? t("device.unavailable") : null,
  ].filter((note) => note !== null);
  return (
    <ListRow
      title={name}
      meta={
        <>
          {notes.length > 0 ? <span>{notes.join(" · ")}</span> : null}
          <span>{neighbours}</span>
        </>
      }
      onOpen={entity ? () => open(point) : undefined}
      actions={<Uplink quality={point.uplink} />}
    />
  );
}

function Uplink({ quality }: { quality: number | null }) {
  const t = useT();
  if (quality === null) return null;
  const rating = linkRating(quality);
  return (
    <span
      className={cn("text-sm tabular-nums", QUALITY_TEXT[rating])}
      title={t("map.uplink")}
    >
      {t("map.lqi", { quality })}
      <span className="sr-only">
        {" "}
        {t("map.uplink")}: {t(LINK_WORD[rating])}
      </span>
    </span>
  );
}
