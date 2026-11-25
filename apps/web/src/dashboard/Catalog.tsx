// The catalog (docs/ui.md §8.2): every entity the dashboard may show, by plugin, with a
// search field. Placed ones are marked, new ones too. With a mouse or pen an entry is dragged
// onto the grid; its add button puts it at the first free spot and is the way in on touch.
import { IconButton, ScrollRegion, type IconType } from "@shelter/sdk";
import { cn } from "@shelter/sdk/lib/utils";
import { Badge } from "@shelter/sdk/ui/badge";
import { Input } from "@shelter/sdk/ui/input";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@shelter/sdk/ui/sheet";
import {
  CheckIcon,
  DotsSixVerticalIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { useHub } from "../core/hub";
import { entityIcon, entryFor, usePluginUis } from "../host/loader";
import { useCatalogDrag } from "./drag";
import { layoutFor, newEntities, type Offer } from "./layout";
import { useOffers } from "./offers";
import { useDashboard } from "./store";

function CatalogList({ draggable }: { draggable: boolean }) {
  const t = useHub((s) => s.t);
  const entities = useHub((s) => s.entities);
  const { offers, groups } = useOffers();
  const modules = usePluginUis();
  const { dashboard, breakpoint, add } = useDashboard();
  const [search, setSearch] = useState("");
  const byEntity = useMemo(
    () => new Map(offers.map((o) => [o.entity, o])),
    [offers],
  );
  if (!dashboard) return null;
  const placed = new Set(
    layoutFor(dashboard, breakpoint, offers).map((it) => it.entity),
  );
  const fresh = newEntities(dashboard, offers);
  const q = search.trim().toLowerCase();
  const shown = groups
    .map((g) => ({
      ...g,
      entities: g.entities.filter(
        (id) => !q || (entities[id]?.name ?? id).toLowerCase().includes(q),
      ),
    }))
    .filter((g) => g.entities.length > 0);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Input
        type="search"
        placeholder={t("catalog.search")}
        aria-label={t("catalog.search")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <ScrollRegion className="flex-1" data-scroll="catalog">
        <div className="flex flex-col gap-4">
          {shown.length === 0 && (
            <p className="text-sm text-muted-foreground">{t("catalog.none")}</p>
          )}
          {shown.map((g) => (
            <section key={g.plugin} className="flex flex-col gap-1">
              <h3 className="px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {g.name}
              </h3>
              <ul className="flex flex-col">
                {g.entities.map((id) => {
                  const entity = entities[id];
                  const offer = byEntity.get(id)!;
                  if (!entity) return null;
                  return (
                    <CatalogEntry
                      key={id}
                      offer={offer}
                      name={entity.name}
                      Icon={entityIcon(entity, entryFor(entity.types, modules))}
                      placed={placed.has(id)}
                      fresh={fresh.has(id)}
                      draggable={draggable}
                      onAdd={() => add(offer, offers)}
                    />
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </ScrollRegion>
    </div>
  );
}

function CatalogEntry({
  offer,
  name,
  Icon,
  placed,
  fresh,
  draggable,
  onAdd,
}: {
  offer: Offer;
  name: string;
  Icon: IconType;
  placed: boolean;
  fresh: boolean;
  draggable: boolean;
  onAdd(): void;
}) {
  const t = useHub((s) => s.t);
  const canDrag = draggable && !placed;
  const drag = useCatalogDrag({ offer, name, Icon }, !canDrag);
  return (
    <li
      ref={drag.ref}
      {...drag.listeners}
      className={cn(
        "group flex min-w-0 items-center gap-2 rounded-md px-2 py-1 hover:bg-accent",
        canDrag && "cursor-grab touch-none",
        drag.isDragging && "opacity-40",
      )}
      data-catalog={offer.entity}
    >
      {/* The entry's icon turns into a grip under the pointer when it can be dragged. */}
      <span className="relative h-4 w-4 shrink-0 text-muted-foreground">
        <Icon
          className={cn("h-4 w-4", canDrag && "group-hover:invisible")}
          aria-hidden
        />
        {canDrag && (
          <DotsSixVerticalIcon
            className="invisible absolute left-0 top-0 h-4 w-4 group-hover:visible"
            aria-hidden
          />
        )}
      </span>
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-sm",
          placed && "text-muted-foreground",
        )}
        title={name}
      >
        {name}
      </span>
      {fresh && <Badge variant="secondary">{t("catalog.new")}</Badge>}
      {placed ? (
        <span
          role="img"
          aria-label={t("catalog.placed")}
          title={t("catalog.placed")}
          className="flex h-8 w-8 shrink-0 items-center justify-center"
        >
          <CheckIcon className="h-4 w-4 text-success" aria-hidden />
        </span>
      ) : (
        <IconButton
          icon={PlusIcon}
          size="sm"
          label={t("catalog.add", { name })}
          onClick={onAdd}
        />
      )}
    </li>
  );
}

/** The catalog beside the main column, from `md`, while editing. */
export function CatalogPanel() {
  const t = useHub((s) => s.t);
  return (
    <aside
      className="hidden w-80 shrink-0 flex-col gap-3 border-l bg-sidebar p-4 md:flex"
      aria-label={t("catalog.title")}
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold">{t("catalog.title")}</h2>
        <p className="text-xs text-muted-foreground">{t("catalog.hint")}</p>
      </div>
      <CatalogList draggable />
    </aside>
  );
}

/** The catalog on the phone: a Sheet the header's add button opens. */
export function CatalogSheet() {
  const t = useHub((s) => s.t);
  const { catalogOpen, setCatalogOpen } = useDashboard();
  return (
    <Sheet open={catalogOpen} onOpenChange={setCatalogOpen}>
      <SheetContent side="bottom" className="flex h-3/4 flex-col">
        <SheetHeader>
          <SheetTitle>{t("catalog.title")}</SheetTitle>
        </SheetHeader>
        <CatalogList draggable={false} />
      </SheetContent>
    </Sheet>
  );
}
