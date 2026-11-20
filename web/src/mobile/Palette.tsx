// The command palette (docs/ui.md §8.1): ⌘K, or the header's button on the phone. It finds
// pages, entities (opens the detail), scenes (runs them) and "Ask…" (starts a chat). Guests
// get the pages, entities and scenes they see.
import { IconButton, stateOf, type EntityOut } from "@shelter/sdk";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@shelter/sdk/ui/command";
import { Box, MessageSquare, Play, Search, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { useAgent, useHub } from "../core/hub";
import { navigate } from "../core/router";
import { useOffers } from "../dashboard/offers";
import { useDetail } from "../host/Detail";
import { NavIcon } from "../host/PageIcon";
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

export function PaletteButton() {
  const t = useHub((s) => s.t);
  const setOpen = usePalette((s) => s.setOpen);
  return (
    <span className="md:hidden">
      <IconButton icon={Search} label={t("palette.open")} onClick={() => setOpen(true)} />
    </span>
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
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder={t("palette.placeholder")} value={query} onValueChange={setQuery} />
      <CommandList>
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
              <MessageSquare aria-hidden />
              {query.trim() ? t("palette.askAbout", { query: query.trim() }) : t("palette.ask")}
            </CommandItem>
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}

/** The entity's icon from its plugin, or a box. */
function EntityIcon({ entity, icon }: { entity: EntityOut; icon?: (e: EntityOut) => LucideIcon | null }) {
  const Icon = icon?.(entity) ?? Box;
  return <Icon aria-hidden />;
}
