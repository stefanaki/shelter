// The Jellyfin library (the hub's `jellyfin` option): its connection, two screens to play on,
// answers to its home, details, browsing and search, and the film its streams serve. Its art
// comes from the media route, drawn by `gallery.ts`'s `artwork`.
import { join } from "node:path";
import type {
  ConnectionOut,
  JsonValue,
} from "../../../packages/ui/src/wire.gen";
import { fixture, type Fixture } from "./fixture";
import { JELLYFIN_CONNECTION } from "./plugins";

type Json = Record<string, JsonValue>;

export const LIB = "jellyfin.library";
const hex = (c: string) => c.repeat(32);
const ref = (id: string, kind: string) => `${id}/${kind}/0`;

function item(n: string, title: string, extra: Json = {}): Json {
  const id = hex(n);
  return {
    id: `${LIB}:item:${id}`,
    source: LIB,
    kind: "movie",
    title,
    image: ref(id, "Primary"),
    backdrop: ref(id, "Backdrop"),
    playable: true,
    browsable: false,
    played: false,
    ...extra,
  };
}

const FILMS: Json[] = [
  item("1", "The 400 Blows", {
    subtitle: "1959",
    duration: 5940,
    resume: 1200,
  }),
  item("2", "Aguirre, the Wrath of God", { subtitle: "1972", duration: 5640 }),
  item("3", "Stalker", { subtitle: "1979", duration: 9660, played: true }),
  item("4", "Late Spring", { subtitle: "1949", duration: 6480 }),
  item("5", "Cléo from 5 to 7", { subtitle: "1962", duration: 5400 }),
  item("6", "Wings of Desire", { subtitle: "1987", duration: 7680 }),
  item("7", "Playtime", { subtitle: "1967", duration: 7500 }),
];
const SERIES = item("a", "The Office", {
  kind: "series",
  subtitle: "2005",
  playable: false,
  browsable: true,
  duration: null,
});
const SHOWS: Json[] = [
  SERIES,
  item("b", "Twin Peaks", {
    kind: "series",
    subtitle: "1990",
    playable: false,
    browsable: true,
    duration: null,
  }),
];

function episode(
  season: number,
  n: number,
  title: string,
  extra: Json = {},
): Json {
  const id = `e${season}${n}`.padEnd(32, "0");
  return {
    ...item("0", title),
    id: `${LIB}:item:${id}`,
    image: ref(id, "Primary"),
    backdrop: ref(id, "Backdrop"),
    kind: "episode",
    subtitle: `S${season} E${n} · The Office`,
    duration: 1320,
    ...extra,
  };
}
const SEASON_1 = [
  episode(1, 1, "Pilot", { played: true }),
  episode(1, 2, "Diversity Day", { played: true }),
  episode(1, 3, "Health Care", { resume: 600 }),
  episode(1, 4, "The Alliance"),
  episode(1, 5, "Basketball"),
];
const SEASON_2 = [
  episode(2, 1, "The Dundies"),
  episode(2, 2, "Sexual Harassment"),
  episode(2, 3, "Office Olympics"),
];
export const FILM_VIEW = `${LIB}:view:${hex("8")}`;
const SHOW_VIEW = `${LIB}:view:${hex("9")}`;

const HOME: Json[] = [
  {
    id: "resume",
    title: "Continue watching",
    items: [FILMS[0], SEASON_1[2]],
    node: `${LIB}:resume`,
  },
  {
    id: "nextup",
    title: "Next up",
    items: [SEASON_1[2]],
    node: `${LIB}:nextup`,
  },
  {
    id: `latest:${hex("8")}`,
    title: "Recently added in Films",
    items: FILMS,
    node: FILM_VIEW,
  },
  {
    id: `latest:${hex("9")}`,
    title: "Recently added in Shows",
    items: SHOWS,
    node: SHOW_VIEW,
  },
];

function folder(id: string, title: string): Json {
  return {
    id,
    source: LIB,
    kind: "folder",
    title,
    playable: false,
    browsable: true,
  };
}

const FILMS_FOLDER = folder(FILM_VIEW, "Films");
const SHOWS_FOLDER = folder(SHOW_VIEW, "Shows");
const season = (n: string, title: string) => ({
  ...SERIES,
  id: `${LIB}:item:${hex(n)}`,
  kind: "season",
  title,
  subtitle: "The Office",
});

function detail(id: string): Json | null {
  if (id === SERIES.id) {
    return {
      item: SERIES,
      parents: [SHOWS_FOLDER],
      overview:
        "A mockumentary on a group of office workers at a paper company in Scranton, Pennsylvania.",
      year: 2005,
      genres: ["Comedy"],
      rating: 8.6,
      age_rating: "TV-14",
      people: [
        { name: "Steve Carell", role: "Michael Scott" },
        { name: "Rainn Wilson", role: "Dwight Schrute" },
        { name: "John Krasinski", role: "Jim Halpert" },
        { name: "Jenna Fischer", role: "Pam Beesly" },
      ],
      sections: [
        { id: "nextup", title: "Next up", items: [SEASON_1[2]] },
        {
          id: `season:${hex("c")}`,
          title: "Season 1",
          items: SEASON_1,
          node: `${LIB}:item:${hex("c")}`,
        },
        {
          id: `season:${hex("d")}`,
          title: "Season 2",
          items: SEASON_2,
          node: `${LIB}:item:${hex("d")}`,
        },
      ],
    };
  }
  const found = [...FILMS, ...SEASON_1, ...SEASON_2].find((i) => i.id === id);
  if (!found) return null;
  const inSeason = SEASON_1.includes(found)
    ? season("c", "Season 1")
    : SEASON_2.includes(found)
      ? season("d", "Season 2")
      : null;
  return {
    item: found,
    parents: inSeason ? [SHOWS_FOLDER, SERIES, inSeason] : [FILMS_FOLDER],
    overview:
      "Antoine, a boy in Paris, is misunderstood by his parents and his teachers. He skips school, runs away, and is sent to a centre for young offenders by the sea.",
    year: 1959,
    genres: ["Drama", "Crime"],
    rating: 8.1,
    age_rating: "PG",
    people: [
      { name: "François Truffaut", role: "Director" },
      { name: "Jean-Pierre Léaud", role: "Antoine Doinel" },
      { name: "Claire Maurier", role: "Gilberte Doinel" },
    ],
    sections: [],
  };
}

function browse(args: Json): Json {
  if (args.node === undefined) {
    return {
      source: LIB,
      title: "Jellyfin",
      items: [
        folder(`${LIB}:latest`, "Recently added"),
        folder(FILM_VIEW, "Films"),
        folder(SHOW_VIEW, "Shows"),
      ],
    };
  }
  if (args.node === SHOW_VIEW)
    return { source: LIB, node: SHOW_VIEW, title: "Shows", items: SHOWS };
  let films = args.unwatched ? FILMS.filter((f) => !f.played) : FILMS;
  if (args.sort === "released")
    films = [...films].sort((a, b) =>
      String(b.subtitle).localeCompare(String(a.subtitle)),
    );
  if (args.reverse) films = [...films].reverse();
  // A second page that holds nothing new: the grid asks for it as its end comes into view.
  if (args.cursor)
    return { source: LIB, node: args.node, items: [], total: films.length };
  return {
    source: LIB,
    node: args.node,
    title: "Films",
    items: films,
    next: "60",
    total: films.length,
  };
}

/** What a search finds by title, of the kinds it asks for. */
function search(args: Json): Json {
  const kinds = (args.kinds as string[] | undefined) ?? [
    "movie",
    "series",
    "episode",
    "collection",
  ];
  const text = String(args.query).toLowerCase();
  const found = [...FILMS, ...SHOWS, ...SEASON_1, ...SEASON_2].filter(
    (i) =>
      kinds.includes(String(i.kind)) &&
      String(i.title).toLowerCase().includes(text),
  );
  return {
    source: LIB,
    title: String(args.query),
    items: found,
    total: found.length,
  };
}

export const JELLYFIN_CONNECTIONS: ConnectionOut[] = [JELLYFIN_CONNECTION];

/** A screen of the media connection, which the hub adds with the `jellyfin` option. */
const screen = (id: string, name: string): Fixture =>
  fixture(id, name, ["media.screen", "media.player"], {
    state: "idle",
    volume: 30,
    features: { streams: true, seek: true, stop: true },
  });

const SCREENS: Fixture[] = [
  screen("media.living", "Living room TV"),
  screen("media.bedroom", "Bedroom TV"),
];

export const JELLYFIN_FIXTURES: Fixture[] = [
  fixture(
    LIB,
    "Jellyfin",
    ["jellyfin.library", "media.library", "media.stream_source"],
    { server: "Den (Jellyfin 10.10.3)", features: { streams: true } },
  ),
  ...SCREENS,
];

const ANSWERS: Record<string, (args: Json) => JsonValue> = {
  "media.library.home": () => HOME,
  "media.library.detail": (args) => detail(String(args.item)),
  "media.library.browse": browse,
  "media.library.search": search,
  "jellyfin.library.set_played": () => null,
};

/** The library's answer to `op`, and a screen's to `media.player.play`; undefined: neither's. */
export function answerJellyfin(
  target: string,
  op: string,
  args: Json,
): JsonValue | undefined {
  if (target === LIB) return ANSWERS[op]?.(args);
  if (SCREENS.some((s) => s.entity.id === target) && op === "media.player.play")
    return null;
  return undefined;
}

/** The film the library resumes first; the hub's `webPlayer: "film"` plays it here. */
export const FILM_ITEM: Json = FILMS[0]!;
export const FILM_ID = String(FILM_ITEM.id);

/** The media connection's stream route for the library, and the film it serves. */
export const JELLYFIN_STREAM = /\/c\/media\/stream\/jellyfin\.library\/.+$/;
export const FILM = join(import.meta.dirname, "film.webm");
