// The jellyfin plugin's UI: the library's card and its page. Players are the screen's (and
// any other stream player's), so it draws no player cards.
import type { PluginUi } from "@shelter/sdk";
import { FilmStripIcon } from "@phosphor-icons/react";
import { LibraryPage } from "./LibraryPage";
import { SourceCard } from "./SourceCard";

export default {
  sizes: { media_source: { min: [4, 3], default: [6, 4], max: [12, 4] } },
  icon: () => FilmStripIcon,
  card: ({ entity, size }) => (entity.type === "media_source" ? <SourceCard entity={entity} size={size} /> : null),
  page: ({ page }) => (page.endsWith(".library") ? <LibraryPage page={page} /> : null),
} satisfies PluginUi;
