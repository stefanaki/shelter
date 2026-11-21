// The command palette (docs/ui.md §8.1): ⌘K, or the header's search button. It finds pages,
// entities (opens the detail), scenes (runs them) and "Ask…" (starts a chat). Guests get the
// pages, entities and scenes they see. On the phone it fills the screen above the keyboard.
import { IconButton, MD_UP, stateOf, useMediaQuery, type EntityOut, type IconType } from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@shelter/sdk/ui/command";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@shelter/sdk/ui/dialog";
import { Kbd } from "@shelter/sdk/ui/kbd";
import { ChatCircle, Cube, MagnifyingGlass, Play } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { useAgent, useHub } from "../core/hub";
import { navigate } from "../core/router";
import { useOffers } from "../dashboard/offers";
import { useDetail } from "../host/Detail";
import { NavIcon } from "../host/PageIcon";
import { useVisibleArea } from "../host/viewport";
import type { Nav } from "./nav";

interface PaletteState {
  open: boolean;
  setOpen(open: boolean): void;
}

export const usePalette = create<PaletteState>()((set) => ({ open: false, setOpen: (open) => set({ open }) }));

/** A scene: an automation with no triggers, as the automation plugin tells them apart. */
function isScene(e: EntityOut): boolean {
  const v = stateOf<{ triggers?: number }>(e);
  return e.type === "automation" && !!v && (v.triggers ?? 0) === 0;
}

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

/** The header's way in: an icon on the phone, a search field look with the shortcut from `md`. */
export function PaletteButton() {
  const t = useHub((s) => s.t);
  const setOpen = usePalette((s) => s.setOpen);
  return (
    <>
      <span className="md:hidden">
        <IconButton icon={MagnifyingGlass} label={t("palette.open")} onClick={() => setOpen(true)} />
      </span>
      <Button
        variant="outline"
        size="sm"
        className="hidden w-56 justify-start gap-2 font-normal text-muted-foreground md:inline-flex"
        onClick={() => setOpen(true)}
      >
        <MagnifyingGlass className="h-4 w-4" aria-hidden />
        <span className="flex-1 text-left">{t("palette.open")}</span>
        <Kbd aria-hidden>{MAC ? "⌘K" : "Ctrl K"}</Kbd>
      </Button>
    </>
  );
}

export function CommandPalette({ nav }: { nav: Nav }) {
  const t = useHub((s) => s.t);
  const owner = useHub((s) => s.client?.role === "owner");
  const order = useHub((s) => s.order);
  const call = useHub((s) => s.call);
  const notify = useHub((s) => s.notify);
  const openDetail = useDetail((s) => s.open);
  const { uis } = useOffers();
  const { open, setOpen } = usePalette();
  const [query, setQuery] = useState("");
  const wide = useMediaQuery(MD_UP);
  const area = useVisibleArea(open && !wide);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        usePalette.getState().setOpen(!usePalette.getState().open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Rebuilt when the entities change, not on state.
  const { devices, scenes } = useMemo(() => {
    const all = order.flatMap((id) => useHub.getState().entities[id] ?? []);
    return { devices: all.filter((e) => !isScene(e)), scenes: all.filter(isScene) };
  }, [order]);

  const done = (then: () => void) => {
    setOpen(false);
    setQuery("");
    then();
  };
  const destinations = [...nav.main.filter((n) => n.id !== "chat"), ...nav.pages, ...(nav.settings ? [nav.settings] : [])];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        // Phone: the whole visible area, so the keyboard never covers the results. From `md`:
        // a dialog held near the top, so it does not jump as the results filter.
        className="left-0 top-0 flex h-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:rounded-none max-md:[&>button:last-child]:hidden max-md:data-[state=closed]:animate-none max-md:data-[state=open]:animate-none md:left-[50%] md:top-[12%] md:h-auto md:max-w-xl md:translate-x-[-50%] md:rounded-lg md:border"
        style={area ? { top: area.top, height: area.height } : undefined}
      >
        <DialogTitle className="sr-only">{t("palette.open")}</DialogTitle>
        <Command className="min-h-0 flex-1 **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground **:[[cmdk-group]]:px-2 **:[[cmdk-input-wrapper]]:border-0 md:**:[[cmdk-input-wrapper]]:pr-12 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 **:[[cmdk-input]]:h-14 **:[[cmdk-input]]:text-base **:[[cmdk-item]]:px-2 **:[[cmdk-item]]:py-3 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5 md:**:[[cmdk-input]]:h-12 md:**:[[cmdk-input]]:text-sm">
          {/* On the phone, Cancel beside the field stands in for the dialog's small close X. */}
          <div className="flex items-center border-b">
            <div className="min-w-0 flex-1">
              <CommandInput placeholder={t("palette.placeholder")} value={query} onValueChange={setQuery} />
            </div>
            <DialogClose asChild>
              <Button variant="ghost" className="mr-1 md:hidden">
                {t("palette.cancel")}
              </Button>
            </DialogClose>
          </div>
          <CommandList className="max-h-none flex-1 overscroll-contain pb-2 md:max-h-[min(60vh,28rem)]">
            <CommandEmpty>{t("palette.none")}</CommandEmpty>
            <CommandGroup heading={t("palette.pages")}>
              {destinations.map((d) => (
                <CommandItem key={d.id} value={`page ${d.label}`} onSelect={() => done(() => (location.hash = d.href))}>
                  <NavIcon icon={d.icon} />
                  {d.label}
                </CommandItem>
              ))}
            </CommandGroup>
            {devices.length > 0 && (
              <CommandGroup heading={t("palette.entities")}>
                {devices.map((e) => (
                  <CommandItem key={e.id} value={`entity ${e.name} ${e.id}`} onSelect={() => done(() => openDetail(e.id))}>
                    <EntityIcon entity={e} icon={uis[e.plugin]?.icon} />
                    {e.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {scenes.length > 0 && (
              <CommandGroup heading={t("palette.scenes")}>
                {scenes.map((e) => (
                  <CommandItem
                    key={e.id}
                    value={`scene ${e.name}`}
                    onSelect={() =>
                      done(
                        () =>
                          void call("automation.run", { automation: e.id }).then(
                            () => notify(t("palette.ran", { name: e.name })),
                            () => undefined,
                          ),
                      )
                    }
                  >
                    <Play aria-hidden />
                    {e.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {owner && (
              <CommandGroup heading={t("nav.chat")}>
                <CommandItem
                  value={`ask ${query}`}
                  onSelect={() =>
                    done(() => {
                      navigate({ name: "chat" });
                      if (query.trim()) useAgent.getState().send(query.trim());
                    })
                  }
                >
                  <ChatCircle aria-hidden />
                  {query.trim() ? t("palette.askAbout", { query: query.trim() }) : t("palette.ask")}
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

/** The entity's icon from its plugin, or a box. */
function EntityIcon({ entity, icon }: { entity: EntityOut; icon?: (e: EntityOut) => IconType | null }) {
  const Icon = icon?.(entity) ?? Cube;
  return <Icon aria-hidden />;
}
