// A page's icon: a lucide name in kebab-case, drawn with DynamicIcon; an unknown name, or
// none, draws the default (docs/ui.md §8.1).
import { PanelsTopLeft, type LucideIcon } from "lucide-react";
import { DynamicIcon, iconNames, type IconName } from "lucide-react/dynamic";

const KNOWN = new Set<string>(iconNames);

export function NavIcon({ icon }: { icon: LucideIcon | string | null }) {
  if (typeof icon === "string" && KNOWN.has(icon)) {
    return <DynamicIcon name={icon as IconName} aria-hidden fallback={() => <PanelsTopLeft aria-hidden />} />;
  }
  const Icon = icon && typeof icon !== "string" ? icon : PanelsTopLeft;
  return <Icon aria-hidden />;
}
