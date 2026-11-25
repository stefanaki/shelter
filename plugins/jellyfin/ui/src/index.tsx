// The library's card and its page. Players are the screens' (and any other stream player's),
// so it draws no player cards.
import type { PluginUi } from "@shelter/sdk";
import { FilmStripIcon } from "@phosphor-icons/react";
import { LibraryPage } from "./LibraryPage";
import { LIBRARY_PAGE } from "./nav";
import { SourceCard } from "./SourceCard";

export default {
  entities: {
    "jellyfin.library": {
      sizes: { min: [4, 3], default: [6, 4], max: [12, 4] },
      icon: () => FilmStripIcon,
      card: SourceCard,
    },
  },
  pages: [{ id: LIBRARY_PAGE, view: LibraryPage }],
} satisfies PluginUi;
