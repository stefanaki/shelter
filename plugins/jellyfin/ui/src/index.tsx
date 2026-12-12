import { Page, type PluginUi } from "@shelter/sdk";
import { FilmStripIcon } from "@phosphor-icons/react";
import { LibraryCard } from "./LibraryCard";
import { LibraryPage } from "./LibraryPage";
import { LIBRARY_PAGE } from "./nav";

export default {
  entities: {
    "jellyfin.library": {
      sizes: { min: [4, 3], default: [6, 4], max: [12, 4] },
      icon: () => FilmStripIcon,
      card: LibraryCard,
    },
  },
  pages: [
    {
      id: LIBRARY_PAGE,
      view: ({ connection }) => (
        <Page width="full">
          <LibraryPage connection={connection} />
        </Page>
      ),
    },
  ],
} satisfies PluginUi;
