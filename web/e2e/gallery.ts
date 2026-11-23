// A page of SDK parts that no plugin page shows yet (slices 43c–43d): its connection, its page,
// and its UI module, written against the shell's shared modules as a built plugin UI is.
type Json = Record<string, unknown>;

export const GALLERY = "gallery";
export const GALLERY_PAGE: Json = { id: "gallery.media", connection: GALLERY, title: { en: "Media parts" }, icon: "film", entities: [], queries: [] };
export const GALLERY_UI = { entry: `/plugins/${GALLERY}/ui/index.js`, css: [] };

/** The module. Its places: a sub-view's header under the toolbar, with lines to scroll; a
 * grid of films (`grid`); and a grid on its way (`loading`). The toolbar's search finds the
 * films by title; its picker lists the hub's players, with a row action on those idle. */
export const GALLERY_MODULE = `
import { createElement as h, useState } from "/sdk/v2/react.js";
import { Button, MediaGrid, MediaSearch, MediaToolbar, PageHeader, PlayerPicker, SearchHits, Stack, Text, useEntities, usePageRoute } from "/sdk/v2/sdk.js";

const isPlayer = (e) => e.type === "media_player";

const SECTIONS = ["Home", "Films", "Shows", "Documentaries", "Kids", "Concerts"].map((label) => ({
  id: label.toLowerCase(),
  label,
  path: label === "Home" ? [] : [label.toLowerCase()],
}));

const TITLES = ["Aguirre, the Wrath of God", "Stalker", "Mirror", "Solaris", "Ran", "Ikiru", "Persona", "Playtime", "Breathless", "Vertigo", "Ordet", "Yi Yi", "Tokyo Story", "Ugetsu"];
const FILMS = TITLES.map((title, i) => ({
  id: "gallery.media:item:" + i,
  source: "gallery.media",
  kind: "movie",
  title,
  subtitle: String(1955 + ((i * 7) % 60)),
  image: "f" + i + "/Primary/0",
}));

function Hits({ text }) {
  const route = usePageRoute();
  const found = FILMS.filter((f) => f.title.toLowerCase().includes(text.toLowerCase()));
  return h(SearchHits, { items: found, loading: false, onSelect: (item) => route.navigate(["item", item.id]) });
}

function Picker() {
  const players = useEntities(isPlayer);
  const [player, setPlayer] = useState(null);
  return h(PlayerPicker, {
    players,
    player: player ?? players[0]?.id ?? null,
    onSelect: setPlayer,
    rowAction: (p) => (p.state?.value?.state === "playing" ? null : h(Button, { variant: "outline", size: "sm" }, "Play here")),
  });
}

function Page() {
  const route = usePageRoute();
  const [where] = route.path;
  const current = SECTIONS.find((s) => s.path.join("/") === route.path.join("/"))?.id ?? null;
  const toolbar = h(MediaToolbar, {
    sections: SECTIONS,
    current,
    search: h(MediaSearch, { label: "Search films and shows", hits: Hits, onSubmit: (text) => route.navigate(["search", text]) }),
    end: h(Picker),
  });
  if (where === "grid") return h(Stack, { gap: 6 }, toolbar, h(MediaGrid, { items: FILMS, onSelect: () => undefined, total: 1432, more: () => undefined }));
  if (where === "loading")
    return h(Stack, { gap: 6 }, toolbar, h(MediaGrid, { items: FILMS.slice(0, 5), onSelect: () => undefined, loading: true, total: 1432 }));
  return h(
    Stack,
    { gap: 6 },
    toolbar,
    h(PageHeader, {
      title: "Aguirre, the Wrath of God",
      crumbs: [{ label: "Films", path: ["films"] }, { label: "Aguirre, the Wrath of God", path: ["item", "aguirre"] }],
      back: ["films"],
    }),
    ...Array.from({ length: 40 }, (_, i) => h(Text, { key: i, role: "body" }, "Line " + (i + 1) + ": the toolbar stays at the top while the page scrolls.")),
  );
}

export default { page: () => h(Page) };
`;
