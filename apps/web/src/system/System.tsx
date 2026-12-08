import { XIcon } from "@phosphor-icons/react";
import { GraphPanel, GraphView, IconButton } from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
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

export function System() {
  const t = useHub((s) => s.t);
  const connections = useHub((s) => s.connections);
  const entities = useEntityRows();
  const pluginNames = usePluginNames();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const graph = useMemo(
    () =>
      buildGraph(
        connections,
        entities,
        pluginNames,
        expanded,
        (item) => describe(item, t).title,
      ),
    [connections, entities, pluginNames, expanded, t],
  );
  const chosen = graph.nodes.find((node) => node.id === selected)?.data.item;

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
    <div className="flex min-h-0 flex-1">
      <GraphView
        label={t("nav.system")}
        nodes={graph.nodes}
        links={graph.links}
        view={(node, state) => (
          <SystemNode data={node.data} selected={state.selected} />
        )}
        selected={selected}
        onNodeClick={click}
        onPaneClick={() => setSelected(null)}
      >
        {chosen ? (
          <GraphPanel position="top-right">
            <Facts item={chosen} close={() => setSelected(null)} />
          </GraphPanel>
        ) : null}
      </GraphView>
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
