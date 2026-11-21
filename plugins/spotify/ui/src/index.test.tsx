import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { handleBack, OpenPageContext, playerTone, PageRouteContext, type MediaDetail, type MediaItem, type MediaSection, type PageOut, type PageRoute } from "@shelter/sdk";
import { Card, Detail, entity, fakeHost } from "@shelter/sdk/testing";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import SpotifyUi from "./index";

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
const HOME: MediaSection[] = [
  { id: "albums", title: "Saved albums", items: [ALBUM], node: `${LIB}:folder:albums` },
  { id: "playlists", title: "Your playlists", items: [PLAYLIST], node: `${LIB}:folder:playlists` },
];
const DETAIL: MediaDetail = {
  item: ALBUM,
  year: 1965,
  genres: ["jazz"],
  people: [],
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
  if (op === "media.search") return { source: LIB, title: args.query, items: [ARTIST, ALBUM, PLAYLIST, SONG] };
  if (op === "spotify.queue") return { source: LIB, title: "Queue", items: [SONG] };
  if (op === "media.browse") return { source: LIB, title: "Your playlists", items: [PLAYLIST] };
  return undefined;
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
  render(<Routed start={start} />);
  return { ...host, actions, asked };
}

function Routed({ start }: { start: string[] }) {
  const [path, navigate] = useState(start);
  const route: PageRoute = { path, href: (to) => `#/${to.join("/")}`, navigate };
  return (
    <PageRouteContext.Provider value={route}>
      <div data-path={path.join("/")}>{SpotifyUi.page!({ page: PAGE.id, surface: "mobile" })}</div>
    </PageRouteContext.Provider>
  );
}

const path = () => document.querySelector("[data-path]")?.getAttribute("data-path");

test("home shows the shelves, translated, and a tile opens its album", async () => {
  spotify();
  expect(await screen.findByText("Saved albums")).toBeTruthy();
  expect(screen.getByText("Your playlists")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: /Pastel Blues/ }));
  expect(path()).toBe(`item/${ALBUM.id}`);
  expect(await screen.findByRole("heading", { name: "Pastel Blues" })).toBeTruthy();
  expect(screen.getByText("Nina Simone · 1965 · jazz")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(path()).toBe("");
});

test("the remote's Back is the shell's: the page does not take it", async () => {
  spotify();
  fireEvent.click(await screen.findByRole("button", { name: /Pastel Blues/ }));
  expect(handleBack()).toBe(false);
  expect(path()).toBe(`item/${ALBUM.id}`);
});

test("an artist's albums are not the saved ones; a track list's more lists all of it", async () => {
  spotify(IDLE, IDLE, ["item", ARTIST.id]);
  expect(await screen.findByRole("heading", { name: "Popular" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Albums" })).toBeTruthy();
  expect(screen.queryByText("Saved albums")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  fireEvent.click(await screen.findByRole("button", { name: /Pastel Blues/ }));
  await screen.findByRole("heading", { name: "Tracks" });
  fireEvent.click(within(screen.getByRole("heading", { name: "Tracks" }).parentElement!).getByRole("button", { name: "More" }));
  expect(path()).toBe(`browse/${ALBUM.id}`);
});

test("search finds every kind; songs show first, the others by their choice", async () => {
  const host = spotify();
  fireEvent.click(screen.getByRole("radio", { name: "Search" }));
  const field = screen.getByRole("searchbox", { name: "Search Spotify" });
  expect(field.getAttribute("placeholder")).toBe("Songs, albums, artists, playlists");
  expect(field.getAttribute("maxlength")).toBe("200");
  fireEvent.change(field, { target: { value: " nina " } });
  fireEvent.submit(screen.getByRole("search"));

  expect(path()).toBe("search/nina");
  const kinds = await screen.findByRole("radiogroup", { name: "Results" });
  expect(within(kinds).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Songs", "Albums", "Artists", "Playlists"]);
  expect(screen.getByRole("button", { name: /Feeling Good/ })).toBeTruthy();
  expect(host.asked.filter((a) => a.op === "media.search").map((a) => a.args)).toEqual([{ source: LIB, query: "nina" }]);

  fireEvent.click(within(kinds).getByRole("radio", { name: "Albums" }));
  fireEvent.click(screen.getByRole("button", { name: /Pastel Blues/ }));
  expect(path()).toBe(`item/${ALBUM.id}`);
});

test("an album plays shuffled on the chosen player: shuffle once it plays, as an idle player has none", async () => {
  const host = spotify(IDLE, PLAYING, ["item", ALBUM.id]);
  await screen.findByRole("heading", { name: "Pastel Blues" });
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

test("devices move playback to another player, which becomes the chosen one", async () => {
  const host = spotify(IDLE, PLAYING, ["devices"]);
  const list = screen.getByRole("list", { name: "Spotify players" });
  expect(within(list).getByText("Playing here · Sinnerman")).toBeTruthy();
  expect(within(list).getAllByRole("button", { name: "Play here" })).toHaveLength(1);

  fireEvent.click(within(list).getByRole("button", { name: "Play here" }));
  await waitFor(() => expect(host.actions).toEqual([{ action: "spotify.activate", args: { player: PC } }]));
  fireEvent.click(screen.getByRole("radio", { name: "Home" }));
  expect(screen.getByRole("radio", { name: "PC" }).getAttribute("aria-checked")).toBe("true");
});

test("the queue view shows what plays and what plays next", async () => {
  spotify(PLAYING, IDLE, ["queue"]);
  expect(screen.getByRole("heading", { name: "Sinnerman" })).toBeTruthy();
  expect(await screen.findByRole("button", { name: /Feeling Good/ })).toBeTruthy();
});

test("a failed search offers Try again, which asks again", async () => {
  spotify(IDLE, IDLE, ["search", "nina"], ["media.search"]);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("radiogroup", { name: "Results" })).toBeTruthy();
});

test("a shelf that failed to load offers Try again, which lists it", async () => {
  spotify(IDLE, IDLE, ["browse", `${LIB}:folder:playlists`], ["media.browse"]);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: /Evening/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

test("a shelf's more lists all of it", async () => {
  spotify();
  await screen.findByText("Your playlists");
  fireEvent.click(screen.getAllByRole("button", { name: "More" })[1]!);
  expect(path()).toBe(`browse/${LIB}:folder:playlists`);
  expect(await screen.findByRole("heading", { name: "Your playlists" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Evening/ })).toBeTruthy();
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
  fireEvent.click(screen.getByRole("button", { name: "More" }));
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

  fireEvent.click(screen.getAllByRole("button", { name: "More" })[1]!);
  expect(openPage.mock.calls).toEqual([[PAGE.id, ["browse", `${LIB}:folder:playlists`]]]);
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

test("a player that plays is toned; a paused one and the library are not", () => {
  const player = (state: string) => entity(PC, "media_player", { state, item: ALBUM });
  expect(SpotifyUi.tone(player("playing"))).toEqual(playerTone(player("playing")));
  expect(SpotifyUi.tone(player("playing"))).not.toBeNull();
  expect(SpotifyUi.tone(player("paused"))).toBeNull();
  expect(SpotifyUi.tone(entity(LIB, "media_source", { server: "Giorgos" }))).toBeNull();
});
