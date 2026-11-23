import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { OpenPageContext, playerTone, type MediaDetail, type MediaItem, type MediaSection, type PageOut } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost, MemoryRoute } from "@shelter/sdk/testing";
import { afterEach, expect, test, vi } from "vitest";
import SpotifyUi from "./index";

/** From md, where the player picker's list is a popover. */
function desktop() {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) => ({ matches: query === "(min-width: 768px)", media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList,
  );
}

afterEach(() => vi.restoreAllMocks());

const LIB = "spotify.library";
const PC = "spotify.pc";
const PHONE = "spotify.pixel_8";
const PAGE: PageOut = {
  id: "spotify.music",
  connection: "spotify",
  title: "Spotify",
  icon: "music",
  entities: [LIB, PC, PHONE],
  queries: ["media.home", "media.browse", "media.search", "media.detail", "spotify.queue"],
};

const item = (native: string, kind: MediaItem["kind"], title: string, more: Partial<MediaItem> = {}): MediaItem => ({
  id: `${LIB}:${native}`,
  source: LIB,
  kind,
  title,
  playable: true,
  browsable: kind !== "track",
  ...more,
});
const ALBUM = item("spotify:album:a1", "album", "Pastel Blues", { subtitle: "Nina Simone", saved: false });
const IN_ALBUM = (n: number, title: string) =>
  item(`spotify:album:a1|spotify:track:t${n}`, "track", title, { subtitle: "Nina Simone", duration: 200 + n, saved: n === 2 });
const SINNERMAN = IN_ALBUM(1, "Sinnerman");
const HUSBAND = IN_ALBUM(2, "Be My Husband");
const ARTIST = item("spotify:artist:r1", "artist", "Nina Simone");
const PLAYLIST = item("spotify:playlist:p1", "playlist", "Evening");
const SONG = item("spotify:track:t9", "track", "Feeling Good", { subtitle: "Nina Simone" });
const PLAYLIST_2 = item("spotify:playlist:p2", "playlist", "Morning");
const HOME: MediaSection[] = [
  { id: "albums", title: "Saved albums", items: [ALBUM], node: `${LIB}:folder:albums` },
  { id: "playlists", title: "Your playlists", items: [PLAYLIST], node: `${LIB}:folder:playlists` },
];
const DETAIL: MediaDetail = {
  item: ALBUM,
  year: 1965,
  genres: ["jazz"],
  people: [],
  parents: [ARTIST],
  sections: [
    { id: "tracks", title: "Tracks", items: [SINNERMAN, HUSBAND], node: ALBUM.id },
    { id: "artists", title: "Artists", items: [ARTIST] },
  ],
};

const ARTIST_DETAIL: MediaDetail = {
  item: ARTIST,
  genres: [],
  people: [],
  sections: [
    { id: "top", title: "Popular", items: [SONG] },
    { id: "albums", title: "Albums", items: [ALBUM], node: ARTIST.id },
  ],
};

const player = (id: string, name: string, value: Record<string, unknown>) =>
  entity(id, "media_player", value, { name, capabilities: ["play", "pause", "seek", "volume", "next_previous"], guests: true });
const IDLE = { state: "idle", volume: 50 };
const PLAYING = {
  state: "playing",
  position: 30,
  position_at: Date.now() / 1000,
  duration: 201,
  volume: 50,
  item: { ...SINNERMAN, id: `${LIB}:spotify:track:t1` },
  shuffle: false,
  repeat: "off",
};

/** The hub's answers to queries; undefined for an action. */
function answers(op: string, args: Record<string, unknown>): unknown {
  if (op === "media.home") return HOME;
  if (op === "media.detail" && String(args.item).includes("artist")) return ARTIST_DETAIL;
  if (op === "media.detail") return DETAIL;
  if (op === "media.search") return search(args);
  if (op === "spotify.queue") return { source: LIB, title: "Queue", items: [SONG] };
  if (op === "media.browse") return browse(args);
  return undefined;
}

/** Every kind at once with no total; one kind a page at a time, songs in two. */
function search(args: Record<string, unknown>) {
  const kinds = args.kinds as string[] | undefined;
  if (!kinds) return { source: LIB, title: args.query, items: [ARTIST, ALBUM, PLAYLIST, SONG] };
  if (kinds[0] === "track") return args.cursor ? { source: LIB, items: [SINNERMAN], total: 2 } : { source: LIB, items: [SONG], next: "10", total: 2 };
  const found = [ARTIST, ALBUM, PLAYLIST].filter((i) => kinds.includes(i.kind));
  return { source: LIB, items: found, total: found.length };
}

/** The library's folders, playlists and liked songs in two pages each. */
function browse(args: Record<string, unknown>) {
  const node = String(args.node);
  if (node.endsWith(":folder:playlists")) {
    return args.cursor ? { source: LIB, items: [PLAYLIST_2], total: 2 } : { source: LIB, title: "Your playlists", items: [PLAYLIST], next: "50", total: 2 };
  }
  if (node.endsWith(":folder:albums")) return { source: LIB, title: "Saved albums", items: [ALBUM], total: 1 };
  if (node.endsWith(":folder:liked")) {
    return args.cursor ? { source: LIB, items: [HUSBAND], total: 3 } : { source: LIB, title: "Liked songs", items: [SONG, SINNERMAN], next: "50", total: 3 };
  }
  return { source: LIB, title: "Albums", items: [ALBUM] };
}

/** `fail` names the queries that fail once before they answer. */
function spotify(pc: Record<string, unknown> = IDLE, phone: Record<string, unknown> = IDLE, start: string[] = [], fail: string[] = []) {
  const actions: { action: string; args: Record<string, unknown> }[] = [];
  const asked: { op: string; args: Record<string, unknown> }[] = [];
  const failing = new Set(fail);
  const host = fakeHost(
    [
      entity(LIB, "media_source", { server: "Giorgos" }, { name: "Spotify", capabilities: ["browse", "search"], guests: true }),
      player(PC, "PC", pc),
      player(PHONE, "Pixel 8", phone),
    ],
    {
      pages: [PAGE],
      role: "guest",
      answer(action, args) {
        if (failing.delete(action)) throw new Error("Spotify is down");
        const answer = answers(action, args);
        if (answer !== undefined) asked.push({ op: action, args });
        if (answer !== undefined) return answer;
        actions.push({ action, args });
        return null;
      },
    },
  );
  render(<MemoryRoute start={start}>{SpotifyUi.page!({ page: PAGE.id })}</MemoryRoute>);
  return { ...host, actions, asked };
}

const path = () => document.querySelector("[data-path]")?.getAttribute("data-path");

test("home shows the shelves, translated, and a tile opens its album under its artist", async () => {
  spotify();
  expect(await screen.findByText("Saved albums")).toBeTruthy();
  expect(screen.getByText("Your playlists")).toBeTruthy();
  const sections = screen.getByRole("navigation", { name: "Sections" });
  expect(within(sections).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("aria-current")])).toEqual([
    ["Home", "page"],
    ["Library", null],
    ["Queue", null],
  ]);

  fireEvent.click(screen.getByRole("button", { name: /Pastel Blues/ }));
  expect(path()).toBe(`item/${ALBUM.id}`);
  expect(await screen.findByRole("heading", { name: "Pastel Blues" })).toBeTruthy();
  expect(screen.getByText("Nina Simone · 1965 · jazz")).toBeTruthy();
  const way = screen.getByRole("navigation", { name: "Where you are" });
  expect(within(way).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
    ["Home", "#/"],
    ["Nina Simone", `#/item/${ARTIST.id}`],
    ["Pastel Blues", null],
  ]);

  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(path()).toBe("");
});

test("Back from an album goes to its artist, also from a link", async () => {
  spotify(IDLE, IDLE, ["item", ALBUM.id]);
  await screen.findByRole("heading", { name: "Pastel Blues" });
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(path()).toBe(`item/${ARTIST.id}`);

  expect(await screen.findByRole("heading", { name: "Popular" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Albums" })).toBeTruthy();
  expect(screen.queryByText("Saved albums")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: /Pastel Blues/ }));
  await screen.findByRole("heading", { name: "Tracks" });
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(path()).toBe(`item/${ARTIST.id}`);
});

test("an album's tracks see all of them", async () => {
  spotify(IDLE, IDLE, ["item", ALBUM.id]);
  await screen.findByRole("heading", { name: "Tracks" });
  fireEvent.click(within(screen.getByRole("heading", { name: "Tracks" }).parentElement!).getByRole("button", { name: "See all" }));
  expect(path()).toBe(`browse/${ALBUM.id}`);
  expect(await screen.findByRole("heading", { name: "Tracks" })).toBeTruthy();
  const way = await screen.findByRole("navigation", { name: "Where you are" });
  await waitFor(() => expect(within(way).getAllByRole("link").map((a) => a.textContent)).toEqual(["Home", "Pastel Blues", "Tracks"]));
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(path()).toBe(`item/${ALBUM.id}`);
});

test("the library: a chip for each folder with its total, each a list that pages", async () => {
  const host = spotify(IDLE, IDLE, ["library"]);
  expect(await screen.findByRole("radio", { name: "Playlists 2" })).toBeTruthy();
  await screen.findByRole("radio", { name: "Liked songs 3" });
  expect(screen.getByRole("radio", { name: "Albums 1" })).toBeTruthy();
  expect(screen.getByRole("radio", { name: "Playlists 2" }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText("1 of 2")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByRole("button", { name: /Morning/ })).toBeTruthy();
  expect(screen.getByText("2 of 2")).toBeTruthy();

  fireEvent.click(screen.getByRole("radio", { name: "Liked songs 3" }));
  expect(path()).toBe("library/liked");
  expect(await screen.findByRole("button", { name: /^Feeling Good/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByRole("button", { name: /^Be My Husband/ })).toBeTruthy();
  expect(screen.getByText("3 of 3")).toBeTruthy();
  const asked = host.asked.filter((a) => a.op === "media.browse").map((a) => [String(a.args.node).split(":").pop(), a.args.cursor ?? null]);
  expect(asked).toEqual([
    ["playlists", null],
    ["albums", null],
    ["liked", null],
    ["playlists", "50"],
    ["liked", "50"],
  ]);
  expect(within(screen.getByRole("navigation", { name: "Sections" })).getByRole("link", { name: "Library" }).getAttribute("aria-current")).toBe("page");
});

test("search: hits as the person types, songs first; the results by kind, one kind a page at a time", async () => {
  desktop();
  const host = spotify();
  const field = await screen.findByRole("combobox", { name: "Search Spotify" });
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: "nina" } });
  await screen.findByRole("option", { name: /Feeling Good/ });
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
    expect.stringContaining("Feeling Good"),
    expect.stringContaining("Pastel Blues"),
    expect.stringContaining("Nina Simone"),
    expect.stringContaining("Evening"),
  ]);
  fireEvent.keyDown(field, { key: "Enter" });
  expect(path()).toBe("search/nina");

  expect(await screen.findByRole("heading", { name: "Results for “nina”" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Top result" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /^Nina Simone Artist/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /^Feeling Good/ })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Albums" })).toBeTruthy();
  const songs = screen.getByRole("heading", { name: "Songs" }).parentElement!;
  fireEvent.click(within(songs).getByRole("button", { name: "See all" }));
  expect(path()).toBe("search/nina/track");
  expect(screen.getByRole("radio", { name: "Songs" }).getAttribute("aria-checked")).toBe("true");
  expect(await screen.findByText("1 of 2")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByText("2 of 2")).toBeTruthy();

  fireEvent.click(screen.getByRole("radio", { name: "Albums" }));
  expect(path()).toBe("search/nina/album");
  fireEvent.click(await screen.findByRole("button", { name: /Pastel Blues/ }));
  expect(path()).toBe(`item/${ALBUM.id}`);
  expect(host.asked.filter((a) => a.op === "media.search").map((a) => [a.args.kinds ?? "every kind", a.args.cursor ?? null])).toEqual([
    ["every kind", null],
    [["track"], null],
    [["track"], "10"],
    [["album"], null],
  ]);
});

test("an album plays shuffled on the chosen player: shuffle once it plays, as an idle player has none", async () => {
  desktop();
  const host = spotify(IDLE, PLAYING, ["item", ALBUM.id]);
  await screen.findByRole("heading", { name: "Pastel Blues" });
  fireEvent.click(screen.getByRole("button", { name: "PC" }));
  fireEvent.click(screen.getByRole("radio", { name: "PC" }));

  fireEvent.click(screen.getByRole("button", { name: "Shuffle play" }));
  await waitFor(() => expect(host.actions).toHaveLength(2));
  expect(host.actions).toEqual([
    { action: "media.play", args: { player: PC, item: ALBUM.id } },
    { action: "media.shuffle", args: { player: PC, on: true } },
  ]);
});

test("on a player with shuffle, shuffle goes on before the album starts", async () => {
  const host = spotify(PLAYING, IDLE, ["item", ALBUM.id]);
  await screen.findByRole("heading", { name: "Pastel Blues" });

  fireEvent.click(screen.getByRole("button", { name: "Shuffle play" }));
  await waitFor(() => expect(host.actions).toHaveLength(2));
  expect(host.actions.map((a) => a.action)).toEqual(["media.shuffle", "media.play"]);
});

test("a track is queued on the chosen player, and the track playing is marked", async () => {
  const host = spotify(PLAYING, IDLE, ["item", ALBUM.id]);
  await screen.findByRole("heading", { name: "Pastel Blues" });
  const rows = screen.getAllByRole("row");
  expect(rows[1]!.getAttribute("aria-current")).toBe("true");

  fireEvent.click(within(rows[2]!).getByRole("button", { name: "Add to queue" }));
  await waitFor(() => expect(host.notices).toEqual(["Added to the queue: Be My Husband"]));
  expect(host.actions).toEqual([{ action: "spotify.add_to_queue", args: { player: PC, item: HUSBAND.id } }]);
});

test("the album and a track are saved and removed, shown at once", async () => {
  const host = spotify(IDLE, IDLE, ["item", ALBUM.id]);
  await screen.findByRole("heading", { name: "Pastel Blues" });

  fireEvent.click(screen.getAllByRole("button", { name: "Save to your library" })[0]!);
  const rows = screen.getAllByRole("row");
  fireEvent.click(within(rows[2]!).getByRole("button", { name: "Remove from your library" }));
  await waitFor(() => expect(host.actions).toHaveLength(2));
  expect(host.actions).toEqual([
    { action: "spotify.save", args: { source: LIB, item: ALBUM.id, saved: true } },
    { action: "spotify.save", args: { source: LIB, item: HUSBAND.id, saved: false } },
  ]);
  expect(screen.getAllByRole("button", { name: "Remove from your library" })).toHaveLength(1);
  expect(within(rows[2]!).getByRole("button", { name: "Save to your library" })).toBeTruthy();
});

test("the picker moves playback to a player that plays nothing, which becomes the chosen one", async () => {
  desktop();
  const host = spotify(PLAYING, IDLE);
  fireEvent.click(await screen.findByRole("button", { name: /^PC/ }));
  const list = await screen.findByRole("radiogroup");
  expect(within(list).getAllByRole("button", { name: "Play here" })).toHaveLength(1);

  fireEvent.click(within(list).getByRole("button", { name: "Play here" }));
  await waitFor(() => expect(host.actions).toEqual([{ action: "spotify.activate", args: { player: PHONE } }]));
  await waitFor(() => expect(screen.getByRole("button", { name: /^Pixel 8/ })).toBeTruthy());
});

test("an old link to the devices opens Home", async () => {
  spotify(IDLE, IDLE, ["devices"]);
  expect(await screen.findByText("Saved albums")).toBeTruthy();
  expect(within(screen.getByRole("navigation", { name: "Sections" })).getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBe("page");
});

test("the queue view shows what plays and what plays next", async () => {
  spotify(PLAYING, IDLE, ["queue"]);
  expect(screen.getByRole("heading", { name: "Sinnerman" })).toBeTruthy();
  expect(await screen.findByRole("button", { name: /Feeling Good/ })).toBeTruthy();
});

test("a failed search offers Try again, which asks again", async () => {
  spotify(IDLE, IDLE, ["search", "nina"], ["media.search"]);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { name: "Top result" })).toBeTruthy();
});

test("a shelf that failed to load offers Try again, which lists it", async () => {
  spotify(IDLE, IDLE, ["browse", `${LIB}:folder:playlists`], ["media.browse"]);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: /Evening/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

test("a home shelf of the library sees all of it in the library", async () => {
  spotify();
  await screen.findByText("Your playlists");
  fireEvent.click(screen.getAllByRole("button", { name: "See all" })[1]!);
  expect(path()).toBe("library/playlists");
  expect(await screen.findByRole("button", { name: /Evening/ })).toBeTruthy();
});

test("the library's card is the home's first shelf, and a tile opens it on the page", async () => {
  fakeHost([entity(LIB, "media_source", {}, { name: "Spotify" })], {
    pages: [PAGE],
    answer: (op, args) => answers(op, args),
  });
  const openPage = vi.fn();
  render(
    <OpenPageContext.Provider value={openPage}>
      <Card ui={SpotifyUi} id={LIB} />
    </OpenPageContext.Provider>,
  );
  expect(await screen.findByText("Saved albums")).toBeTruthy();
  expect(screen.queryByText("Your playlists")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: /Pastel Blues/ }));
  fireEvent.click(screen.getByRole("button", { name: "See all" }));
  expect(openPage.mock.calls).toEqual([
    [PAGE.id, ["item", ALBUM.id]],
    [PAGE.id, []],
  ]);
});

test("the library's detail has every shelf; a shelf's more opens it on the page", async () => {
  fakeHost([entity(LIB, "media_source", {}, { name: "Spotify" })], {
    pages: [PAGE],
    answer: (op, args) => answers(op, args),
  });
  const openPage = vi.fn();
  render(
    <OpenPageContext.Provider value={openPage}>
      <Detail ui={SpotifyUi} id={LIB} />
    </OpenPageContext.Provider>,
  );
  expect(await screen.findByText("Your playlists")).toBeTruthy();

  fireEvent.click(screen.getAllByRole("button", { name: "See all" })[1]!);
  expect(openPage.mock.calls).toEqual([[PAGE.id, ["library", "playlists"]]]);
});

test("a player's card plays and pauses; its detail adds the queue", async () => {
  const host = fakeHost([player(PC, "PC", PLAYING)], { answer: (op, args) => answers(op, args) ?? null });
  const { unmount } = render(<Card ui={SpotifyUi} id={PC} />);
  expect(screen.getByText("Sinnerman")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  await act(async () => undefined);
  expect(host.entity(PC).state?.value?.state).toBe("paused");
  unmount();

  render(<Detail ui={SpotifyUi} id={PC} />);
  expect(screen.getByText("Next up")).toBeTruthy();
  expect(await screen.findByRole("button", { name: /Feeling Good/ })).toBeTruthy();
});

test("a player that plays is toned, a paused one fainter; the library is not", () => {
  const player = (state: string) => entity(PC, "media_player", { state, item: ALBUM });
  expect(SpotifyUi.tone(player("playing"))).toEqual(playerTone(player("playing")));
  expect(SpotifyUi.tone(player("playing"))).not.toBeNull();
  expect(SpotifyUi.tone(player("paused"))?.level).toBeLessThan(1);
  expect(SpotifyUi.tone(entity(LIB, "media_source", { server: "Giorgos" }))).toBeNull();
});
