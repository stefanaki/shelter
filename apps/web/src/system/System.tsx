// The system map (docs/ui.md §8.7): the hub, its plugins, their connections and entities,
// from what the socket's sync already brings, so it changes as they do.
import "@xyflow/react/dist/base.css";
import "./flow.css";
import {
  CornersOutIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  XIcon,
} from "@phosphor-icons/react";
import { IconButton, MD_UP, useMediaQuery } from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import {
  Background,
  Panel,
  ReactFlow,
  useReactFlow,
  type Edge,
} from "@xyflow/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { adminQuery } from "../core/admin";
import { useHub } from "../core/hub";
import { navigate } from "../core/router";
import { useDetail } from "../host/Detail";
import {
  buildGraph,
  kindOf,
  type EntityRow,
  type Item,
  type SystemNode as SystemNodeType,
} from "./graph";
import { connectionStatus, describe, SystemNode } from "./SystemNode";

const NODE_TYPES = { system: SystemNode };
const FIT_WIDE = { maxZoom: 1 };
// A phone cannot fit the whole map at a size it can read: it shows the middle, and pans.
const FIT_PHONE = { minZoom: 0.7, maxZoom: 1 };

function useFit() {
  return useMediaQuery(MD_UP) ? FIT_WIDE : FIT_PHONE;
}

export function System() {
  const connections = useHub((s) => s.connections);
  const entities = useEntityRows();
  const pluginNames = usePluginNames();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const fit = useFit();
  const graph = useMemo(
    () => buildGraph(connections, entities, pluginNames, expanded),
    [connections, entities, pluginNames, expanded],
  );
  const nodes = useMemo(
    () =>
      graph.nodes.map((node) =>
        node.id === selected ? { ...node, selected: true } : node,
      ),
    [graph, selected],
  );
  const chosen = nodes.find((node) => node.id === selected)?.data.item;

  const click = (node: SystemNodeType) => {
    const item = node.data.item;
    if (item.kind === "group") {
      setExpanded((before) => toggled(before, node.id));
      setSelected(null);
    } else if (item.kind === "entity") {
      useDetail.getState().open(item.entity.id);
    } else {
      setSelected(node.id);
    }
  };

  return (
    <div className="system-flow relative min-h-0 flex-1">
      <ReactFlow<SystemNodeType, Edge>
        nodes={nodes}
        edges={graph.edges}
        nodeTypes={NODE_TYPES}
        onNodeClick={(_, node) => click(node)}
        onPaneClick={() => setSelected(null)}
        nodesDraggable={false}
        nodesConnectable={false}
        fitView
        fitViewOptions={fit}
        minZoom={0.1}
      >
        <Background gap={24} />
        <Panel position="bottom-left">
          <Zoom />
        </Panel>
        {chosen ? (
          <Panel position="top-right">
            <Facts item={chosen} close={() => setSelected(null)} />
          </Panel>
        ) : null}
      </ReactFlow>
    </div>
  );
}

function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** The entities as the map draws them. A state's value changes often; the map redraws only
 * when an entity comes, goes, is renamed or changes its status. */
function useEntityRows(): EntityRow[] {
  const key = useHub((s) =>
    JSON.stringify(
      Object.values(s.entities).map((e): EntityRow => ({
        id: e.id,
        name: e.name,
        connection: e.connection,
        type: e.types[0] ?? "",
        kind: kindOf(e.types),
        status: e.state?.status ?? null,
      })),
    ),
  );
  return useMemo(() => JSON.parse(key) as EntityRow[], [key]);
}

/** The installed plugins' names; until they come, or if the call fails, the map shows ids. */
function usePluginNames(): ReadonlyMap<string, string> {
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    let current = true;
    adminQuery("connections.plugins", {}).then(
      (plugins) => {
        if (current) setNames(new Map(plugins.map((p) => [p.id, p.name])));
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);
  return names;
}

function Zoom() {
  const t = useHub((s) => s.t);
  const flow = useReactFlow();
  const fit = useFit();
  return (
    <div className="flex flex-col rounded-lg border bg-card">
      <IconButton
        icon={MagnifyingGlassPlusIcon}
        label={t("system.zoomIn")}
        onClick={() => void flow.zoomIn()}
      />
      <IconButton
        icon={MagnifyingGlassMinusIcon}
        label={t("system.zoomOut")}
        onClick={() => void flow.zoomOut()}
      />
      <IconButton
        icon={CornersOutIcon}
        label={t("system.fit")}
        onClick={() => void flow.fitView(fit)}
      />
    </div>
  );
}

function Facts({ item, close }: { item: Item; close(): void }) {
  const t = useHub((s) => s.t);
  const { icon: ItemIcon, title } = describe(item, t);

  let rows: [string, ReactNode][] = [];
  let action: ReactNode = null;
  switch (item.kind) {
    case "hub":
      rows = [
        [t("system.plugins"), item.plugins],
        [t("settings.connections"), item.connections],
      ];
      break;
    case "plugin":
      rows = [
        [t("settings.connectionId"), item.id],
        [t("settings.connections"), item.connections],
      ];
      break;
    case "connection":
      rows = [
        [t("settings.plugin"), item.connection.plugin],
        [t("settings.connectionId"), item.connection.id],
        [t("system.status"), connectionStatus(item.connection, t)],
      ];
      action = (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => navigate({ name: "settings", tab: "connections" })}
        >
          {t("settings.tab.connections")}
        </Button>
      );
      break;
    case "group":
    case "entity":
      break;
  }
  return (
    <section
      aria-label={title}
      className="flex w-72 flex-col gap-3 rounded-lg border bg-popover p-4 text-popover-foreground shadow-popover"
    >
      <div className="flex items-center gap-2">
        <ItemIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
        />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
          {title}
        </h2>
        <IconButton
          icon={XIcon}
          label={t("system.close")}
          size="sm"
          className="-mr-2"
          onClick={close}
        />
      </div>
      <dl className="flex flex-col gap-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex gap-3">
            <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {action}
    </section>
  );
}
