// Where plugin UIs are drawn (docs/ui.md §7): an entity's card and detail, and a plugin's
// page. An entity is drawn with the entry of its first type that a loaded UI registers, a
// page by its plugin's UI. Each slot draws inside an error boundary. While the module loads
// it draws nothing; if it fails, lacks the slot, or the slot draws nothing, the shell's
// placeholder shows instead.
import {
  OpenPageContext,
  type CardSize,
  type CardSizes,
  type Entity,
  type EntityUi,
  type OpenPage,
} from "@shelter/sdk";
import {
  Component,
  createContext,
  useCallback,
  useContext,
  type ReactNode,
} from "react";
import { useHub } from "../core/hub";
import { pageTitle, type ShownPage } from "../core/view";
import { useEntityEntry, usePluginUi, type EntityEntry } from "./loader";

/** The sizes of the shell's placeholder card (an entity no loaded UI draws). */
export const PLACEHOLDER_SIZES: CardSizes = {
  min: [2, 2],
  default: [4, 2],
  max: [6, 4],
};

/** Opens a page of a connection, by the page's id in its plugin's UI, at a place in it. The
 * shell provides it; a slot gives a plugin UI `useOpenPage` for the slot's connection. */
export type OpenConnectionPage = (
  connection: string,
  page: string,
  path?: string[],
) => void;
export const OpenConnectionPageContext = createContext<OpenConnectionPage>(
  () => undefined,
);

/** The size an entity's card is drawn at by default. */
export function defaultSize(entry: EntityUi | null): CardSize {
  const [w, h] = entry?.sizes?.default ?? PLACEHOLDER_SIZES.default;
  return { w, h };
}

/** The size an entity's card is drawn at in the detail: its largest. */
function largestSize(entry: EntityUi | null): CardSize {
  const [w, h] = entry?.sizes?.max ?? PLACEHOLDER_SIZES.max;
  return { w, h };
}

/** An entity's card, drawn by the UI that registers its type. */
export function EntityCard({
  entityId,
  size,
}: {
  entityId: string;
  size?: CardSize;
}) {
  const entity = useHub((s) => s.entities[entityId]);
  const found = useEntityEntry(entity);
  if (!entity) return null;
  const entry = found.status === "ready" ? found.entry : null;
  const card = entry?.card;
  return (
    <Slot
      source={entrySource(found)}
      connection={entity.connection}
      draw={card && (() => card({ entity, size: size ?? defaultSize(entry) }))}
      fallback={<Placeholder entity={entity} />}
    />
  );
}

/** An entity's full controls: its entry's `detail`, else its card at the largest size,
 * else the shell's placeholder. `close` closes what it is drawn in. */
export function EntityDetail({
  entity,
  close,
}: {
  entity: Entity;
  close(): void;
}) {
  const found = useEntityEntry(entity);
  const entry = found.status === "ready" ? found.entry : null;
  const detail = entry?.detail;
  return (
    <Slot
      source={entrySource(found)}
      connection={entity.connection}
      draw={detail && (() => detail({ entity, close }))}
      fallback={<EntityCard entityId={entity.id} size={largestSize(entry)} />}
    />
  );
}

/** A plugin page for one connection, drawn by its plugin's UI. */
export function PageSlot({ page }: { page: ShownPage }) {
  const loaded = usePluginUi(page.plugin);
  const view =
    loaded.status === "ready"
      ? loaded.ui.pages?.find((p) => p.id === page.page.id)?.view
      : undefined;
  const source: Source =
    loaded.status === "ready"
      ? {
          status: "ready",
          plugin: page.plugin,
          key: `${loaded.key}#${page.id}`,
        }
      : { status: loaded.status === "loading" ? "loading" : "none" };
  return (
    <section className="min-w-0" data-page={page.id}>
      <Slot
        source={source}
        connection={page.connection}
        draw={view && (() => view({ connection: page.connection }))}
        fallback={<FallbackPage page={page} />}
      />
    </section>
  );
}

/** What the shell draws for an entity no loaded UI can draw. */
function Placeholder({ entity }: { entity: Entity }) {
  const t = useHub((s) => s.t);
  return (
    <p
      data-placeholder={entity.id}
      className="p-4 text-sm text-muted-foreground"
    >
      {t("slot.none", { name: entity.name })}
    </p>
  );
}

function FallbackPage({ page }: { page: ShownPage }) {
  const locale = useHub((s) => s.locale);
  const t = useHub((s) => s.t);
  return (
    <div className="flex flex-col gap-2 p-4">
      <h1 className="text-xl font-semibold">{pageTitle(page, locale, t)}</h1>
      <p className="text-sm text-muted-foreground">{t("page.unavailable")}</p>
    </div>
  );
}

/** The module a slot draws with, as far as it has loaded; none when there is none or it
 * failed. `key` names the function the slot calls: another one is another component, so
 * its hooks start afresh. */
type Source =
  | { status: "none" | "loading" }
  | { status: "ready"; plugin: string; key: string };

function entrySource(found: EntityEntry): Source {
  if (found.status !== "ready") return found;
  return {
    status: "ready",
    plugin: found.plugin,
    key: `${found.key}#${found.type}`,
  };
}

/** `draw` calls one slot of a module; missing, it is the fallback. */
function Slot({
  source,
  connection,
  draw,
  fallback,
}: {
  source: Source;
  connection: string;
  draw: (() => ReactNode) | undefined;
  fallback: ReactNode;
}) {
  if (source.status === "loading") return null;
  if (source.status !== "ready" || !draw) return <>{fallback}</>;
  return (
    <Boundary key={source.key} plugin={source.plugin} fallback={fallback}>
      <ForConnection connection={connection}>
        <Draw draw={draw} fallback={fallback} />
      </ForConnection>
    </Boundary>
  );
}

/** Gives the plugin UI inside `useOpenPage` for `connection`'s pages. */
function ForConnection({
  connection,
  children,
}: {
  connection: string;
  children: ReactNode;
}) {
  const open = useContext(OpenConnectionPageContext);
  const openPage = useCallback<OpenPage>(
    (page, path) => open(connection, page, path),
    [open, connection],
  );
  return (
    <OpenPageContext.Provider value={openPage}>
      {children}
    </OpenPageContext.Provider>
  );
}

/** Calls the slot itself, so "nothing to draw" (null) can fall back. Its hooks belong to
 * this component, which always calls the same slot of the same module. */
function Draw({
  draw,
  fallback,
}: {
  draw: () => ReactNode;
  fallback: ReactNode;
}) {
  const out = draw();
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
