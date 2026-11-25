// A plugin whose UI draws `@shelter/media`'s parts on a page: its connection, its players, the
// media connection whose route serves their art, and its UI module, written against the
// shell's shared modules as a built plugin UI is.
import type {
  ConnectionOut,
  PageOut,
  UiOut,
} from "../../../packages/ui/src/wire.gen";
import { fixture, type Fixture } from "./fixture";

const GALLERY = "gallery";
/** The media connection: art goes through its `image/` route. */
const MEDIA = "media";
const PAGES: PageOut[] = [
  {
    id: "media",
    title: { en: "Media parts" },
    icon: "film-strip",
    guests: false,
  },
];
export const GALLERY_UI: UiOut = {
  entry: `/plugins/${GALLERY}/ui/index.js`,
  css: [],
  pages: PAGES,
};

function connection(id: string, name: string, ui: UiOut | null): ConnectionOut {
  return {
    id,
    plugin: id,
    name,
    status: "running",
    health: { level: "ok", problem: null },
    ui,
  };
}

/** The media connection, whose routes serve the art of every library. */
export const MEDIA_CONNECTION = connection(MEDIA, "Media", null);

export const GALLERY_CONNECTION = connection(
  GALLERY,
  "Media parts",
  GALLERY_UI,
);

const PLAYER = ["gallery.player", "media.player"];
const SO_WHAT = {
  id: "gallery.library:t0",
  source: "gallery.library",
  kind: "track",
  title: "So What",
  subtitle: "Miles Davis",
  image: "t0/Primary/0",
};

/** Players with no entry of their own type, so `@shelter/media` draws them. One plays; the
 * other two are idle screens. */
export const GALLERY_FIXTURES: Fixture[] = [
  fixture("gallery.desk", "Desk speakers", PLAYER, {
    state: "playing",
    item: SO_WHAT,
    title: "So What",
    position: 61,
    duration: 214,
    volume: 40,
    shuffle: true,
    repeat: "off",
    features: { seek: true, skip: true },
  }),
  fixture("gallery.living", "Living room TV", PLAYER, {
    state: "idle",
    volume: 30,
    features: { seek: true, streams: true },
  }),
  fixture("gallery.bedroom", "Bedroom TV", PLAYER, {
    state: "idle",
    volume: 30,
    features: { seek: true, streams: true },
  }),
];

/** Requests for every library's art through the media connection's route. */
export const MEDIA_ART = /\/c\/media\/image\/.+$/;

/** A picture for each art path, its colours from the path. */
export function artwork(path: string): string {
  let hash = 0;
  for (const c of path) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
<rect width="640" height="360" fill="hsl(${hue} 35% 30%)"/><circle cx="480" cy="120" r="90" fill="hsl(${(hue + 40) % 360} 45% 55%)"/>
<rect y="250" width="640" height="110" fill="hsl(${(hue + 200) % 360} 25% 18%)"/></svg>`;
}

/** The module. Its places: a sub-view's header under the toolbar, with lines to scroll; a
 * grid of films (`grid`); and a grid on its way (`loading`). The toolbar's search finds the
 * films by title; its picker lists the hub's players, with a row action on those idle. */
export const GALLERY_MODULE = `
import { createElement as h, useState } from "/sdk/v3/react.js";
import { Button, PageHeader, Stack, Text, useEntities, usePageRoute } from "/sdk/v3/sdk.js";
import { MediaGrid, MediaSearch, MediaToolbar, PlayerPicker, SearchHits } from "/sdk/v3/media.js";

const PLAYERS = { type: "media.player" };

const SECTIONS = ["Home", "Films", "Shows", "Documentaries", "Kids", "Concerts"].map((label) => ({
  id: label.toLowerCase(),
  label,
  path: label === "Home" ? [] : [label.toLowerCase()],
}));

const TITLES = ["Aguirre, the Wrath of God", "Stalker", "Mirror", "Solaris", "Ran", "Ikiru", "Persona", "Playtime", "Breathless", "Vertigo", "Ordet", "Yi Yi", "Tokyo Story", "Ugetsu"];
const FILMS = TITLES.map((title, i) => ({
  id: "gallery.library:" + i,
  source: "gallery.library",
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
  const players = useEntities(PLAYERS);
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

export default { pages: [{ id: "media", view: () => h(Page) }] };
`;
