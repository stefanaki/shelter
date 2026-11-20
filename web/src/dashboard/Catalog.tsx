// The catalog (docs/ui.md §8.2): every entity the dashboard may show, by plugin, with a
// search field. Placed ones are marked, new ones too. An item is dragged onto the grid or
// added with its button at the first free spot; on touch, the button is the way in.
import { IconButton } from "@shelter/sdk";
import { Badge } from "@shelter/sdk/ui/badge";
import { Input } from "@shelter/sdk/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@shelter/sdk/ui/sheet";
import { Box, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useHub } from "../core/hub";
import { ScrollRegion } from "../host/ScrollRegion";
import { layoutFor, newEntities } from "./layout";
import { useOffers } from "./offers";
import { useDashboard } from "./store";

function CatalogList() {
  const t = useHub((s) => s.t);
  const entities = useHub((s) => s.entities);
  const { offers, groups, uis } = useOffers();
  const { dashboard, breakpoint, add, setDragging } = useDashboard();
  const [search, setSearch] = useState("");
  const byEntity = useMemo(() => new Map(offers.map((o) => [o.entity, o])), [offers]);
  if (!dashboard) return null;
  const placed = new Set(layoutFor(dashboard, breakpoint, offers).map((it) => it.entity));
  const fresh = newEntities(dashboard, offers);
  const q = search.trim().toLowerCase();
  const shown = groups
    .map((g) => ({ ...g, entities: g.entities.filter((id) => !q || (entities[id]?.name ?? id).toLowerCase().includes(q)) }))
    .filter((g) => g.entities.length > 0);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Input type="search" placeholder={t("catalog.search")} aria-label={t("catalog.search")} value={search} onChange={(e) => setSearch(e.target.value)} />
      <ScrollRegion className="flex-1" data-scroll="catalog">
        <div className="flex flex-col gap-4">
        {shown.length === 0 && <p className="text-sm text-muted-foreground">{t("catalog.none")}</p>}
        {shown.map((g) => (
          <section key={g.plugin} className="flex flex-col gap-1">
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{g.name}</h3>
            <ul className="flex flex-col">
              {g.entities.map((id) => {
                const entity = entities[id];
                const offer = byEntity.get(id)!;
                if (!entity) return null;
                const Icon = uis[entity.plugin]?.icon?.(entity) ?? Box;
                const isPlaced = placed.has(id);
                return (
                  <li
                    key={id}
                    draggable={!isPlaced}
                    // react-grid-layout's drop from outside reads the size from the store's `dragging`.
                    onDragStart={(e) => {
                      setDragging(offer);
                      e.dataTransfer.setData("text/plain", id);
                    }}
                    onDragEnd={() => setDragging(null)}
                    className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent"
                    data-catalog={id}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-sm">{entity.name}</span>
                    {fresh.has(id) && <Badge variant="secondary">{t("catalog.new")}</Badge>}
                    {isPlaced ? (
                      <Badge variant="outline">{t("catalog.placed")}</Badge>
                    ) : (
                      <IconButton icon={Plus} size="sm" label={t("catalog.add", { name: entity.name })} onClick={() => add(offer, offers)} />
                    )}
                  </li>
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

/** The catalog beside the main column, from `md`, while editing. */
export function CatalogPanel() {
  const t = useHub((s) => s.t);
  return (
    <aside className="hidden w-72 shrink-0 flex-col gap-3 border-l p-4 md:flex" aria-label={t("catalog.title")}>
      <h2 className="text-base font-semibold">{t("catalog.title")}</h2>
      <CatalogList />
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
        <CatalogList />
      </SheetContent>
    </Sheet>
  );
}
