// The Spotify connection's entities and its answers on the Spotify page's screens: the
// library, the players it plays on, its queries' results, and one picture for every cover.
import type { JsonValue } from "../../../packages/ui/src/wire.gen";
import { fixture, type Fixture } from "./fixture";

type Json = Record<string, JsonValue>;

export const LIB = "spotify.library";

const PLAYER = ["spotify.player", "media.player"];
const FEATURES = { seek: true, skip: true };

function music(
  native: string,
  kind: string,
  title: string,
  extra: Json = {},
): Json {
  return {
    id: `${LIB}:${native}`,
    source: LIB,
    kind,
    title,
    image: "cover",
    playable: true,
    browsable: kind !== "track",
    ...extra,
  };
}
const ALBUMS = [
  "Kind of Blue",
  "A Love Supreme",
  "Blue Train",
  "Mingus Ah Um",
  "Time Out",
  "Moanin'",
  "Somethin' Else",
  "Speak No Evil",
].map((title, i) =>
  music(`spotify:album:a${i}`, "album", title, {
    subtitle: ["Miles Davis", "John Coltrane", "Charles Mingus", "Art Blakey"][
      i % 4
    ]!,
    saved: true,
  }),
);
const PLAYLISTS = [
  "Late night",
  "Sunday morning",
  "Focus",
  "Dinner with friends",
  "Rainy days",
  "Road trip",
].map((title, i) =>
  music(`spotify:playlist:p${i}`, "playlist", title, { subtitle: "Giorgos" }),
);
const KIND_OF_BLUE = [
  "So What",
  "Freddie Freeloader",
  "Blue in Green",
  "All Blues",
  "Flamenco Sketches with a title long enough to be cut",
].map((title, i) =>
  music(`spotify:album:a0|spotify:track:t${i}`, "track", title, {
    subtitle: "Miles Davis",
    duration: [562, 589, 337, 693, 566][i]!,
    saved: i === 1,
  }),
);
const MILES = music("spotify:artist:r0", "artist", "Miles Davis");
const RECENT = KIND_OF_BLUE.slice(0, 3).map((t, i) => ({
  ...t,
  id: `${LIB}:spotify:track:t${i}`,
  saved: null,
}));

/** The library, the desk speakers playing So What and an idle phone, all for guests. */
export const SPOTIFY_FIXTURES: Fixture[] = [
  fixture(LIB, "Spotify", ["spotify.library", "media.library"], {
    server: "Giorgos",
    features: { streams: false },
  }),
  fixture("spotify.pc", "Desk speakers", PLAYER, {
    state: "playing",
    item: RECENT[0]!,
    title: "So What",
    position: 61,
    duration: 214,
    volume: 40,
    shuffle: true,
    repeat: "off",
    features: FEATURES,
  }),
  fixture("spotify.pixel_8", "Pixel 8", PLAYER, {
    state: "idle",
    volume: 70,
    features: FEATURES,
  }),
];

const HOME: JsonValue = [
  {
    id: "recent",
    title: "Recently played",
    items: RECENT,
    node: `${LIB}:folder:recent`,
  },
  {
    id: "playlists",
    title: "Your playlists",
    items: PLAYLISTS,
    node: `${LIB}:folder:playlists`,
  },
  {
    id: "albums",
    title: "Saved albums",
    items: ALBUMS,
    node: `${LIB}:folder:albums`,
  },
];

function detail(args: Json): Json {
  if (String(args.item).includes("artist")) {
    return {
      item: MILES,
      genres: ["jazz", "cool jazz"],
      people: [],
      sections: [
        { id: "top", title: "Popular", items: RECENT },
        {
          id: "albums",
          title: "Albums",
          items: ALBUMS.slice(0, 5),
          node: MILES.id!,
        },
      ],
    };
  }
  return {
    item: ALBUMS[0]!,
    year: 1959,
    genres: ["jazz"],
    people: [],
    parents: [MILES],
    sections: [
      {
        id: "tracks",
        title: "Tracks",
        items: KIND_OF_BLUE,
        node: ALBUMS[0]!.id!,
      },
      { id: "artists", title: "Artists", items: [MILES] },
    ],
  };
}

/** The library's folders: playlists in two pages (the grid asks for the second as its end
 * comes into view), the saved albums and the liked songs. */
function browse(args: Json): Json {
  const node = String(args.node);
  if (node.endsWith(":folder:albums"))
    return {
      source: LIB,
      node,
      title: "Saved albums",
      items: ALBUMS,
      total: ALBUMS.length,
    };
  if (node.endsWith(":folder:liked")) {
    // A last page of new tracks: the list asks for it as its end comes into view.
    if (args.cursor)
      return {
        source: LIB,
        node,
        items: KIND_OF_BLUE.map((t) => ({ ...t, id: `${String(t.id)}x` })),
        total: 10,
      };
    return {
      source: LIB,
      node,
      title: "Liked songs",
      items: KIND_OF_BLUE,
      total: 10,
      next: "50",
    };
  }
  if (args.cursor)
    return {
      source: LIB,
      node,
      items: PLAYLISTS.map((p) => ({
        ...p,
        id: `${String(p.id)}y`,
        title: `${String(p.title)} 2`,
      })),
      total: 18,
    };
  return {
    source: LIB,
    node,
    title: "Your playlists",
    items: [
      ...PLAYLISTS,
      ...PLAYLISTS.map((p) => ({ ...p, id: `${String(p.id)}x` })),
    ],
    next: "50",
    total: 18,
  };
}

/** Every kind at once, or one kind with its total. */
function search(args: Json): Json {
  const every = [
    MILES,
    ...ALBUMS.slice(0, 4),
    ...PLAYLISTS.slice(0, 2),
    ...KIND_OF_BLUE,
  ];
  const kinds = args.kinds as string[] | undefined;
  if (!kinds) return { source: LIB, title: args.query ?? null, items: every };
  const found = every.filter((i) => kinds.includes(String(i.kind)));
  return {
    source: LIB,
    title: args.query ?? null,
    items: found,
    total: found.length,
  };
}

/** What plays next; the player's detail asks for it with or without the page. */
const QUEUE: Json = {
  source: LIB,
  title: "Queue",
  items: KIND_OF_BLUE.slice(1),
};

/** The library's queries and a player's queue; undefined for any other call. */
export function answerSpotify(
  target: string,
  op: string,
  args: Json,
): JsonValue | undefined {
  if (target === LIB) {
    if (op === "media.library.home") return HOME;
    if (op === "media.library.detail") return detail(args);
    if (op === "media.library.browse") return browse(args);
    if (op === "media.library.search") return search(args);
  }
  if (target.startsWith("spotify.") && op === "spotify.player.queue")
    return QUEUE;
  return undefined;
}

/** Requests for the library's covers through the media connection's route. */
export const SPOTIFY_ART = /\/c\/media\/image\/spotify\.library\/.+$/;

export const COVER = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">
<rect width="300" height="300" fill="#1f3b5c"/><circle cx="150" cy="150" r="96" fill="#2f5d8a"/><circle cx="150" cy="150" r="18" fill="#e8c86a"/></svg>`;
