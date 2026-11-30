// The command palette (docs/ui.md §8.1): ⌘K, or the header's search button. It finds pages,
// entities (opens the detail), scenes (runs them) and "Ask…" (starts a chat, for an owner while
// an agent connection runs). Guests get the pages, entities and scenes they see. On the phone it
// fills the screen.
import {
  IconButton,
  operations,
  ScrollRegion,
  stateOf,
  type Entity,
} from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@shelter/sdk/ui/command";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@shelter/sdk/ui/dialog";
import { Kbd } from "@shelter/sdk/ui/kbd";
import {
  ChatCircleIcon,
  MagnifyingGlassIcon,
  PlayIcon,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import type {
  AutomationOperations,
  AutomationState,
} from "../core/automation.gen";
import { useAgent, useHub } from "../core/hub";
import { useDetail } from "../host/Detail";
import {
  entityIcon,
  entryFor,
  usePluginUis,
  type PluginModule,
} from "../host/loader";
import { NavIcon } from "../host/PageIcon";
import type { Nav } from "./nav";

interface PaletteState {
  open: boolean;
  setOpen(open: boolean): void;
}

const automation = operations<AutomationOperations>();

/** A scene: an automation with no triggers, as the automation plugin tells them apart (D14). */
function isScene(e: Entity): boolean {
  const value = stateOf<AutomationState>(e);
  return (
    e.types.includes("automation.automation") &&
    value !== null &&
    (value.triggers ?? 0) === 0
  );
}

export const usePalette = create<PaletteState>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

/** The header's way in: an icon on the phone, a search field look with the shortcut from `md`. */
export function PaletteButton() {
  const t = useHub((s) => s.t);
  const setOpen = usePalette((s) => s.setOpen);
  return (
    <>
      <span className="md:hidden">
        <IconButton
          icon={MagnifyingGlassIcon}
          label={t("palette.open")}
          onClick={() => setOpen(true)}
        />
      </span>
      <Button
        variant="outline"
        size="sm"
        className="hidden w-56 justify-start gap-2 font-normal text-muted-foreground md:inline-flex"
        onClick={() => setOpen(true)}
      >
        <MagnifyingGlassIcon className="h-4 w-4" aria-hidden />
        <span className="flex-1 text-left">{t("palette.open")}</span>
        <Kbd aria-hidden>{MAC ? "⌘K" : "Ctrl K"}</Kbd>
      </Button>
    </>
  );
}

export function CommandPalette({ nav }: { nav: Nav }) {
  const t = useHub((s) => s.t);
  const notify = useHub((s) => s.notify);
  const order = useHub((s) => s.order);
  const openDetail = useDetail((s) => s.open);
  const modules = usePluginUis();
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

  // Rebuilt when the entities change or the palette opens, not on each state: a scene is told
  // apart by its state.
  const { devices, scenes } = useMemo(() => {
    const all = order.flatMap((id) => useHub.getState().entities[id] ?? []);
    return {
      devices: all.filter((e) => !isScene(e)),
      scenes: all.filter(isScene),
    };
  }, [order, open]);

  const done = (then: () => void) => {
    setOpen(false);
    setQuery("");
    then();
  };
  const destinations = [
    ...nav.main.filter((n) => n.id !== "chat"),
    ...nav.pages,
    ...(nav.settings ? [nav.settings] : []),
    ...(nav.system ? [nav.system] : []),
  ];
  const chat = nav.main.find((n) => n.id === "chat");
  const question = query.trim();
  // The store already says why a call failed.
  const runScene = (scene: Entity) =>
    void automation.call(scene.id, "automation.automation.run", {}).then(
      () => notify(t("palette.ran", { name: scene.name })),
      () => undefined,
    );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        // Phone: the whole visible area, above the keyboard where the browser resizes the page
        // for it (docs/ui.md §5). From `md`:
        // a dialog held near the top, so it does not jump as the results filter.
        className="left-0 top-0 flex h-dvh max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:max-w-none max-md:[&>button:last-child]:hidden max-md:data-[state=closed]:animate-none max-md:data-[state=open]:animate-none md:left-[50%] md:top-[12%] md:h-auto md:max-w-xl md:translate-x-[-50%] md:rounded-lg md:border"
      >
        <DialogTitle className="sr-only">{t("palette.open")}</DialogTitle>
        <Command className="min-h-0 flex-1 **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground **:[[cmdk-group]]:px-2 **:data-[slot=command-input-wrapper]:h-14 **:data-[slot=command-input-wrapper]:border-0 md:**:data-[slot=command-input-wrapper]:h-12 md:**:data-[slot=command-input-wrapper]:pr-12 **:data-[slot=command-input-wrapper]:[&_svg]:size-5 **:[[cmdk-input]]:h-14 **:[[cmdk-input]]:text-base **:[[cmdk-item]]:px-2 **:[[cmdk-item]]:py-3 [&_[cmdk-item]_svg:not([class*='size-'])]:size-5 md:**:[[cmdk-input]]:h-12 md:**:[[cmdk-input]]:text-sm">
          {/* On the phone, Cancel beside the field stands in for the dialog's small close X. */}
          <div className="flex items-center border-b">
            <div className="min-w-0 flex-1">
              <CommandInput
                placeholder={t("palette.placeholder")}
                value={query}
                onValueChange={setQuery}
              />
            </div>
            <DialogClose asChild>
              <Button variant="ghost" className="mr-1 md:hidden">
                {t("palette.cancel")}
              </Button>
            </DialogClose>
          </div>
          {/* The theme's scrollbar, not the browser's: the region scrolls, the list does not.
              From `md` the viewport holds the height cap, since the dialog sizes to its content. */}
          <ScrollRegion className="flex-1 md:flex-none md:**:data-[slot=scroll-area-viewport]:max-h-[min(60vh,28rem)]">
            <CommandList className="max-h-none overflow-visible pb-2">
              <CommandEmpty>{t("palette.none")}</CommandEmpty>
              <CommandGroup heading={t("palette.pages")}>
                {destinations.map((d) => (
                  <CommandItem
                    key={d.id}
                    value={`page ${d.label}`}
                    onSelect={() => done(() => (location.hash = d.href))}
                  >
                    <NavIcon icon={d.icon} />
                    {d.label}
                  </CommandItem>
                ))}
              </CommandGroup>
              {devices.length > 0 && (
                <CommandGroup heading={t("palette.entities")}>
                  {devices.map((e) => (
                    <CommandItem
                      key={e.id}
                      value={`entity ${e.name} ${e.id}`}
                      onSelect={() => done(() => openDetail(e.id))}
                    >
                      <EntityIcon entity={e} modules={modules} />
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
                      onSelect={() => done(() => runScene(e))}
                    >
                      <PlayIcon aria-hidden />
                      {e.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {chat && (
                <CommandGroup heading={chat.label}>
                  <CommandItem
                    value={`ask ${query}`}
                    onSelect={() =>
                      done(() => {
                        location.hash = chat.href;
                        if (question) useAgent.getState().send(question);
                      })
                    }
                  >
                    <ChatCircleIcon aria-hidden />
                    {question
                      ? t("palette.askAbout", { query: question })
                      : t("palette.ask")}
                  </CommandItem>
                </CommandGroup>
              )}
            </CommandList>
          </ScrollRegion>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

function EntityIcon({
  entity,
  modules,
}: {
  entity: Entity;
  modules: readonly PluginModule[];
}) {
  const Icon = entityIcon(entity, entryFor(entity.types, modules));
  return <Icon aria-hidden />;
}
