// Where plugin UIs are drawn (plugin-ui-plan decisions 2-5): an entity's card, a plugin's
// page, the TV's idle screen. Each slot asks the entity's (or page's) plugin UI to draw it,
// inside an error boundary. While the module loads, if it fails, or if it draws nothing, the
// shell's fallback shows instead.
import { FallbackCard, SurfaceContext, type EntityOut, type PluginUi, type UiProps } from "@shelter/sdk";
import type { Page } from "@shelter/sdk/v1";
import { Component, useContext, type ReactNode } from "react";
import { useHub } from "../core/hub";
import { text } from "../core/view";
import { usePluginUi } from "./loader";

/** An entity's card, drawn by its plugin. */
export function EntityCard({ entityId }: { entityId: string }) {
  const entity = useHub((s) => s.entities[entityId]);
  const surface = useContext(SurfaceContext);
  if (!entity) return null;
  return (
    <Slot
      plugin={entity.plugin}
      props={{ slot: "card", entity, surface }}
      fallback={<FallbackCard entity={entity} />}
    />
  );
}

/** A plugin page. Pages are named `<connection>.<id>`; the connection names the plugin. */
export function PageSlot({ page }: { page: Page }) {
  const plugin = useHub((s) => pluginOfPage(s.connections, page));
  const surface = useContext(SurfaceContext);
  return (
    <section className="plugin-page" data-page={page.id}>
      <Slot
        plugin={plugin}
        props={{ slot: "page", page: page.id, surface }}
        fallback={<FallbackPage page={page} />}
      />
    </section>
  );
}

/** The TV's idle screen: what plugins draw there for their entities (e.g. the forecast). */
export function IdleSlots({ entities }: { entities: EntityOut[] }) {
  return (
    <>
      {entities.map((entity) => (
        <Slot key={entity.id} plugin={entity.plugin} props={{ slot: "idle", entity, surface: "tv" }} fallback={null} />
      ))}
    </>
  );
}

export function pluginOfPage(connections: { id: string; plugin: string }[], page: Page): string {
  const connection = page.id.split(".")[0] ?? "";
  return connections.find((c) => c.id === connection)?.plugin ?? connection;
}

function FallbackPage({ page }: { page: Page }) {
  const locale = useHub((s) => s.locale);
  const t = useHub((s) => s.t);
  return (
    <div className="fallback-page">
      <h1 className="view-title">{text(page.title, locale)}</h1>
      <p className="muted">{t("page.unavailable")}</p>
    </div>
  );
}

function Slot({ plugin, props, fallback }: { plugin: string; props: UiProps; fallback: ReactNode }) {
  const loaded = usePluginUi(plugin);
  if (loaded.status !== "ready") return <>{fallback}</>;
  return (
    <Boundary key={loaded.key} plugin={plugin} fallback={fallback}>
      <Draw ui={loaded.ui} props={props} fallback={fallback} />
    </Boundary>
  );
}

/** Calls the plugin's function itself, so "nothing to draw" (null) can fall back. Its hooks
 * belong to this component, which always calls the same function. */
function Draw({ ui, props, fallback }: { ui: PluginUi; props: UiProps; fallback: ReactNode }) {
  const out = ui(props);
  return <>{out ?? fallback}</>;
}

class Boundary extends Component<
  { plugin: string; fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.error(`plugin ${this.props.plugin}: its UI failed`, error);
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
