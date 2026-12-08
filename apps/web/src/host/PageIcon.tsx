import {
  BluetoothIcon,
  CirclesFourIcon,
  CpuIcon,
  FilmStripIcon,
  FlowArrowIcon,
  GraphIcon,
  HardDrivesIcon,
  MusicNotesIcon,
  NewspaperIcon,
  PlugsConnectedIcon,
  SquaresFourIcon,
} from "@phosphor-icons/react";
import type { IconType } from "@shelter/sdk";

const PAGE_ICONS = new Map<string, IconType>([
  ["bluetooth", BluetoothIcon],
  ["circles-four", CirclesFourIcon],
  ["cpu", CpuIcon],
  ["film-strip", FilmStripIcon],
  ["flow-arrow", FlowArrowIcon],
  ["graph", GraphIcon],
  ["hard-drives", HardDrivesIcon],
  ["music-notes", MusicNotesIcon],
  ["newspaper", NewspaperIcon],
  ["plugs-connected", PlugsConnectedIcon],
]);

function pageIcon(name: string | null): IconType {
  return (name === null ? undefined : PAGE_ICONS.get(name)) ?? SquaresFourIcon;
}

export function NavIcon({
  icon,
  active = false,
}: {
  icon: IconType | string | null;
  active?: boolean;
}) {
  const Icon =
    icon === null || typeof icon === "string" ? pageIcon(icon) : icon;
  return <Icon weight={active ? "fill" : "regular"} aria-hidden />;
}
