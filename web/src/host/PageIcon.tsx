// A nav item's icon. A page names its icon in kebab-case; the shell bundles only the icons in
// PAGE_ICONS, so an unknown name, or none, draws the default (docs/ui.md §8.1).
import { Bluetooth, Camera, FilmStrip, FlowArrow, HardDrives, MusicNotes, Newspaper, SquaresFour } from "@phosphor-icons/react";
import type { IconType } from "@shelter/sdk";

const PAGE_ICONS = new Map<string, IconType>([
  ["bluetooth", Bluetooth],
  ["camera", Camera],
  ["film-strip", FilmStrip],
  ["flow-arrow", FlowArrow],
  ["hard-drives", HardDrives],
  ["music-notes", MusicNotes],
  ["newspaper", Newspaper],
]);

/** The icon for a page's `icon` name: the default for an unknown name or none. */
function pageIcon(name: string | null): IconType {
  return (name === null ? undefined : PAGE_ICONS.get(name)) ?? SquaresFour;
}

/** Filled while `active`: the nav item of the view on screen. */
export function NavIcon({ icon, active = false }: { icon: IconType | string | null; active?: boolean }) {
  const Icon = icon === null || typeof icon === "string" ? pageIcon(icon) : icon;
  return <Icon weight={active ? "fill" : "regular"} aria-hidden />;
}
