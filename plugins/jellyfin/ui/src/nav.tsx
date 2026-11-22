// Places in the library's page (its `PageRoute.path`): ["item", id] is an item's detail,
// ["browse", id] a folder (a library, a shelf), and the tabs are [], ["libraries", id?, sort?,
// "unwatched"?] and ["search", text?].
import { Button, Inline, usePageRoute, type MediaItem } from "@shelter/sdk";
import { ArrowLeftIcon } from "@phosphor-icons/react";
import { useT } from "./i18n";

/** Where opening an item goes: a Jellyfin item has a detail; a library or a shelf is browsed. */
export function placeOf(item: MediaItem): string[] {
  return item.id.includes(":item:") ? ["item", item.id] : ["browse", item.id];
}

export function useOpen(): (item: MediaItem) => void {
  const route = usePageRoute();
  return (item) => route.navigate(placeOf(item));
}

/** Back to the page's top; the phone's own Back goes to the last place. */
export function BackButton() {
  const t = useT();
  const route = usePageRoute();
  return (
    <Inline>
      <Button variant="ghost" size="sm" onClick={() => route.navigate([])}>
        <ArrowLeftIcon aria-hidden />
        {t("jf.back")}
      </Button>
    </Inline>
  );
}
