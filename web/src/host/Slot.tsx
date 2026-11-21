// Where plugin UIs are drawn (docs/ui.md §7): an entity's card and detail, a plugin's page,
// the TV's idle screen. Each slot asks the entity's (or page's) plugin UI to draw it, inside
// an error boundary. While the module loads it draws nothing; if it fails, lacks the slot,
// or the slot draws nothing, the shell's placeholder shows instead.
import {
  SurfaceContext,
  type CardSize,
  type CardSizes,
  type EntityOut,
  type PageOut,
  type PluginUi,
} from "@shelter/sdk";
import { Component, useContext, type ReactNode } from "react";
import { useHub } from "../core/hub";
import { text } from "../core/view";
import { usePluginUi } from "./loader";

/** The sizes of the shell's placeholder card (a plugin with no UI, or a failed one). */
export const PLACEHOLDER_SIZES: CardSizes = { min: [2, 2], default: [4, 2], max: [6, 4] };

/** The size an entity's card is drawn at by default. */
export function defaultSize(ui: PluginUi | null, entity: EntityOut): CardSize {
  const [w, h] = ui?.sizes?.[entity.type]?.default ?? PLACEHOLDER_SIZES.default;
  return { w, h };
}

/** An entity's card, drawn by its plugin. */
export function EntityCard({ entityId, size }: { entityId: string; size?: CardSize }) {
  const entity = useHub((s) => s.entities[entityId]);
  const surface = useContext(SurfaceContext);
  const loaded = usePluginUi(entity?.plugin ?? "");
  if (!entity) return null;
  const ui = loaded.status === "ready" ? loaded.ui : null;
  return (
    <Slot
      plugin={entity.plugin}
      draw={ui?.card && (() => ui.card!({ entity, surface, size: size ?? defaultSize(ui, entity) }))}
      fallback={<Placeholder entity={entity} />}
    />
  );
}

/** The size an entity's card is drawn at in the detail: its largest. */
export function largestSize(ui: PluginUi | null, entity: EntityOut): CardSize {
  const [w, h] = ui?.sizes?.[entity.type]?.max ?? PLACEHOLDER_SIZES.max;
  return { w, h };
}

/** An entity's full controls: its plugin's `detail`, else its card at the largest size,
 * else the shell's placeholder. */
export function EntityDetail({ entity }: { entity: EntityOut }) {
  const surface = useContext(SurfaceContext);
  const loaded = usePluginUi(entity.plugin);
  const ui = loaded.status === "ready" ? loaded.ui : null;
  return (
    <Slot
      plugin={entity.plugin}
      draw={ui?.detail && (() => ui.detail!({ entity, surface }))}
      fallback={<EntityCard entityId={entity.id} size={largestSize(ui, entity)} />}
    />
  );
}

/** A plugin page, drawn by its connection's plugin. */
export function PageSlot({ page }: { page: PageOut }) {
  const plugin = useHub((s) => pluginOfPage(s.connections, page));
  const surface = useContext(SurfaceContext);
  const loaded = usePluginUi(plugin);
  const ui = loaded.status === "ready" ? loaded.ui : null;
  return (
    <section className="min-w-0" data-page={page.id}>
      <Slot
        plugin={plugin}
        draw={ui?.page && (() => ui.page!({ page: page.id, surface }))}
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
        <IdleSlot key={entity.id} entity={entity} />
      ))}
    </>
  );
}

function IdleSlot({ entity }: { entity: EntityOut }) {
  const loaded = usePluginUi(entity.plugin);
  const ui = loaded.status === "ready" ? loaded.ui : null;
  return <Slot plugin={entity.plugin} draw={ui?.idle && (() => ui.idle!({ entity }))} fallback={null} />;
}

function pluginOfPage(connections: { id: string; plugin: string }[], page: PageOut): string {
  return connections.find((c) => c.id === page.connection)?.plugin ?? page.connection;
}

/** What the shell draws for an entity its plugin cannot draw. */
function Placeholder({ entity }: { entity: EntityOut }) {
  const t = useHub((s) => s.t);
  return (
    <p data-placeholder={entity.id} className="p-4 text-sm text-muted-foreground">
      {t("slot.none", { name: entity.name })}
    </p>
  );
}

function FallbackPage({ page }: { page: PageOut }) {
  const locale = useHub((s) => s.locale);
  const t = useHub((s) => s.t);
  return (
    <div className="flex flex-col gap-2 p-4">
      <h1 className="text-xl font-semibold">{text(page.title, locale)}</h1>
      <p className="text-sm text-muted-foreground">{t("page.unavailable")}</p>
    </div>
  );
}

/** `draw` calls one slot of the plugin's module; missing, it is the fallback. */
function Slot({ plugin, draw, fallback }: { plugin: string; draw: (() => ReactNode) | undefined; fallback: ReactNode }) {
  const loaded = usePluginUi(plugin);
  if (loaded.status === "loading") return null;
  if (loaded.status !== "ready" || !draw) return <>{fallback}</>;
  return (
    <Boundary key={loaded.key} plugin={plugin} fallback={fallback}>
      <Draw draw={draw} fallback={fallback} />
    </Boundary>
  );
}

/** Calls the slot itself, so "nothing to draw" (null) can fall back. Its hooks belong to
 * this component, which always calls the same slot of the same module. */
function Draw({ draw, fallback }: { draw: () => ReactNode; fallback: ReactNode }) {
  const out = draw();
  return <>{out ?? fallback}</>;
}

class Boundary extends Component<{ plugin: string; fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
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
