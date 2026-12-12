import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { OpenPageContext } from "@shelter/sdk";
import { mediaClient, MediaRoute } from "@shelter/media/testing";
import { Card, entity, fakeHost, fakeScreen } from "@shelter/sdk/testing";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import JellyfinUi from "./index";
import type { MediaDetail, MediaItem, MediaSection } from "./types.gen";

beforeEach(() => {
  localStorage.clear();
  fakeScreen((query) => query === "(min-width: 768px)");
});

afterEach(() => vi.restoreAllMocks());

const LIB = "jellyfin.library";
const LIBRARY = entity(
  LIB,
  ["jellyfin.library", "media.library", "media.stream_source"],
  { server: "Den (Jellyfin 10.10.3)", features: { streams: true } },
  { name: "Jellyfin", guests: true },
);
const LIBRARY_PAGE = JellyfinUi.pages.find((p) => p.id === "library")!;
const id = (n: string) => `${LIB}:item:${n.repeat(32)}`;
const item = (
  n: string,
  title: string,
  extra: Partial<MediaItem> = {},
): MediaItem => ({
  id: id(n),
  source: LIB,
  kind: "movie",
  title,
  playable: true,
  browsable: false,
  ...extra,
});
const folder = (
  n: string,
  title: string,
  kind: MediaItem["kind"] = "folder",
): MediaItem => ({
  id: `${LIB}:view:${n.repeat(32)}`,
  source: LIB,
  kind,
  title,
  browsable: true,
  playable: false,
});

const FILMS = folder("8", "Films");
const SHOWS = folder("9", "Shows");
const FILM = item("1", "The 400 Blows", {
  subtitle: "1959",
  duration: 5940,
  resume: 1200,
  backdrop: `${"1".repeat(32)}/Backdrop/0`,
});
const AGUIRRE = item("a", "Aguirre");
const SERIES = item("2", "Twin Peaks", {
  kind: "series",
  playable: false,
  browsable: true,
});
const SEASON_1 = item("6", "Season 1", {
  kind: "season",
  playable: false,
  browsable: true,
});
const episode = (
  n: string,
  title: string,
  code: string,
  extra: Partial<MediaItem> = {},
) =>
  item(n, title, {
    kind: "episode",
    subtitle: `${code} · Twin Peaks`,
    duration: 2820,
    ...extra,
  });
const PILOT = episode("3", "Pilot", "S1 E1", { played: true });
const TRACES = episode("4", "Traces to Nowhere", "S1 E2");
const RETURN = episode("5", "My Log Has a Message for You", "S2 E1");

const HOME: MediaSection[] = [
  {
    id: "resume",
    title: "Continue watching",
    items: [FILM],
    node: `${LIB}:resume`,
  },
  {
    id: "latest:v",
    title: "Recently added in Shows",
    items: [SERIES],
    node: SHOWS.id,
  },
];

function detailOf(item: string, played: Set<string>): MediaDetail {
  const mark = (i: MediaItem) => ({
    ...i,
    played: played.has(i.id) || i.played,
  });
  if (item === SERIES.id) {
    return {
      item: mark(SERIES),
      overview: "An FBI agent comes to a logging town.",
      year: 1990,
      parents: [SHOWS],
      sections: [
        { id: "nextup", title: "Next up", items: [TRACES] },
        {
          id: `season:${"6".repeat(32)}`,
          title: "Season 1",
          items: [PILOT, TRACES],
        },
        { id: `season:${"7".repeat(32)}`, title: "Season 2", items: [RETURN] },
      ],
    };
  }
  if (item === PILOT.id)
    return {
      item: mark(PILOT),
      year: 1990,
      parents: [SHOWS, SERIES, SEASON_1],
    };
  const film = [FILM, AGUIRRE].find((f) => f.id === item) ?? FILM;
  return {
    item: mark(film),
    overview: "A boy in Paris.",
    year: 1959,
    genres: ["Drama"],
    rating: 8.1,
    parents: [FILMS],
    people: [{ name: "François Truffaut", role: "Director" }],
  };
}

type Args = Record<string, unknown>;

function browse(args: Args) {
  if (args.node === undefined)
    return {
      source: LIB,
      items: [
        { ...FILMS, id: `${LIB}:latest`, title: "Recently added" },
        FILMS,
        SHOWS,
      ],
    };
  if (args.node === SHOWS.id) return { source: LIB, items: [SERIES], total: 1 };
  if (args.unwatched) return { source: LIB, items: [AGUIRRE], total: 1 };
  return args.cursor
    ? { source: LIB, items: [AGUIRRE], total: 2 }
    : { source: LIB, items: [FILM], next: "60", total: 2 };
}

function search(args: Args) {
  const kinds = (args.kinds as string[] | undefined) ?? [
    "movie",
    "series",
    "episode",
  ];
  const found = [FILM, AGUIRRE, SERIES, PILOT].filter((i) =>
    kinds.includes(i.kind),
  );
  return { source: LIB, items: found, total: found.length };
}

const screenPlayer = (id: string, name: string) =>
  entity(
    id,
    ["screen.player", "media.player"],
    { state: "idle", features: { streams: true } },
    { name, connection: "screen" },
  );
const PLAYERS = [
  screenPlayer("screen.tv", "Living room TV"),
  screenPlayer("screen.bedroom", "Bedroom TV"),
];

function hub(role: "owner" | "guest" = "owner") {
  const sent: { target: string; op: string; args: Args }[] = [];
  const played = new Set<string>();
  const host = fakeHost([LIBRARY, ...PLAYERS], {
    role,
    answer(target, op, sentArgs) {
      const args = sentArgs as Args;
      sent.push({ target, op, args });
      if (op === "media.library.home") return HOME;
      if (op === "media.library.browse") return browse(args);
      if (op === "media.library.search") return search(args);
      if (op === "media.library.detail")
        return detailOf(String(args.item), played);
      if (op === "jellyfin.library.set_played") {
        if (args.played) played.add(String(args.item));
        else played.delete(String(args.item));
      }
      return null;
    },
  });
  const ops = (op: string) =>
    sent
      .filter((s) => s.op === op)
      .map((s) =>
        s.target === LIB ? s.args : { target: s.target, ...s.args },
      );
  return { host, ops };
}

function Routed({ start = [] }: { start?: string[] }) {
  return (
    <MediaRoute start={start}>
      <LIBRARY_PAGE.view connection="jellyfin" />
    </MediaRoute>
  );
}

const at = () =>
  document.querySelector("[data-path]")?.getAttribute("data-path");
const sections = () => screen.getByRole("navigation", { name: "Sections" });

test("the toolbar names Home and each library, and marks where the person is", async () => {
  hub();
  render(<Routed />);

  await waitFor(() =>
    expect(
      within(sections())
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Home", "Films", "Shows"]),
  );
  expect(
    within(sections())
      .getByRole("link", { name: "Home" })
      .getAttribute("aria-current"),
  ).toBe("page");
  expect(
    within(sections())
      .getByRole("link", { name: "Films" })
      .getAttribute("href"),
  ).toBe(`#/library/${FILMS.id}`);

  // A film opened from Home keeps Home current: the place the person came from.
  fireEvent.click(
    (await screen.findAllByRole("button", { name: /^The 400 Blows/ }))[0]!,
  );
  await screen.findByRole("heading", { name: "The 400 Blows" });
  expect(
    within(sections())
      .getByRole("link", { name: "Home" })
      .getAttribute("aria-current"),
  ).toBe("page");
});

test("a film linked to straight is in its library", async () => {
  hub();
  render(<Routed start={["item", FILM.id]} />);

  await screen.findByRole("heading", { name: "The 400 Blows" });
  await waitFor(() =>
    expect(
      within(sections())
        .getByRole("link", { name: "Films" })
        .getAttribute("aria-current"),
    ).toBe("page"),
  );
});

test("the hero resumes its film on the chosen player, More info opens it, a tile plays its own", async () => {
  const { ops } = hub();
  render(<Routed />);

  const hero = await screen.findByRole("region", { name: "The 400 Blows" });
  fireEvent.click(
    within(hero).getByRole("button", { name: "Resume from 20:00" }),
  );
  fireEvent.click(
    screen.getAllByRole("button", { name: "Play The 400 Blows" })[0]!,
  );
  expect(ops("media.player.play")).toEqual([
    { target: "screen.tv", item: FILM.id, resume: true },
    { target: "screen.tv", item: FILM.id, resume: true },
  ]);
  // A show is not played from its tile: it opens.
  expect(screen.queryByRole("button", { name: "Play Twin Peaks" })).toBeNull();

  fireEvent.click(within(hero).getByRole("button", { name: "More info" }));
  await waitFor(() => expect(at()).toBe(`item/${FILM.id}`));
});

test("a film's detail: its backdrop behind its head, its cast and crew as faces", async () => {
  hub();
  const { container } = render(<Routed start={["item", FILM.id]} />, {
    wrapper: mediaClient(),
  });

  await screen.findByRole("heading", { name: "The 400 Blows" });
  const head = container.querySelector("[data-media-backdrop]")!;
  expect(head.querySelector("img")?.getAttribute("src")).toBe(
    `/c/media/image/${LIB}/${"1".repeat(32)}/Backdrop/0?w=1920`,
  );
  expect(
    within(head as HTMLElement).getByRole("heading", {
      name: "The 400 Blows",
    }),
  ).toBeTruthy();
  const people = screen
    .getByRole("heading", { name: "Cast and crew" })
    .closest("section")!;
  expect(
    within(people)
      .getAllByRole("listitem")
      .map((p) => p.textContent),
  ).toEqual(["François TruffautDirector"]);
});

test("home, then a series, a season and an episode played on the screen chosen", async () => {
  const { ops } = hub();
  render(<Routed />);

  expect(
    await screen.findByRole("region", { name: "The 400 Blows" }),
  ).toBeTruthy(); // the hero
  fireEvent.click(screen.getByRole("button", { name: "Twin Peaks" }));

  expect(
    await screen.findByRole("heading", { name: "Twin Peaks" }),
  ).toBeTruthy();
  expect(ops("media.library.detail")).toEqual([{ item: SERIES.id }]);
  // The next episode is marked, in the season that opens first.
  const first = screen.getByRole("list", { name: "Season 1" });
  expect(within(first).getAllByRole("listitem")[1]!.textContent).toContain(
    "Next up",
  );

  fireEvent.mouseDown(screen.getByRole("tab", { name: "Season 2" }));
  const second = await screen.findByRole("list", { name: "Season 2" });
  expect(at()).toBe(`item/${SERIES.id}/season:${"7".repeat(32)}`);
  fireEvent.click(screen.getByRole("button", { name: /^Living room TV/ }));
  fireEvent.click(screen.getByRole("radio", { name: "Bedroom TV" }));
  fireEvent.click(
    within(second).getByRole("button", { name: `Play ${RETURN.title}` }),
  );
  expect(ops("media.player.play")).toEqual([
    { target: "screen.bedroom", item: RETURN.id, resume: true },
  ]);

  // Back leaves the series, not the season it showed.
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(
    await screen.findByRole("heading", { name: "Continue watching" }),
  ).toBeTruthy();
});

test("an episode names the way to it, and Back goes to its season", async () => {
  hub();
  render(<Routed start={["item", PILOT.id]} />);

  expect(await screen.findByRole("heading", { name: "Pilot" })).toBeTruthy();
  const way = screen.getByRole("navigation", { name: "Where you are" });
  expect(
    within(way)
      .getAllByRole("link")
      .map((a) => [a.textContent, a.getAttribute("href")]),
  ).toEqual([
    ["Shows", `#/library/${SHOWS.id}`],
    ["Pilot", null],
  ]);
  fireEvent.keyDown(
    within(way).getByRole("button", { name: "Places between" }),
    { key: "Enter" },
  );
  const menu = await screen.findByRole("menu");
  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((a) => [a.textContent, a.getAttribute("href")]),
  ).toEqual([
    ["Twin Peaks", `#/item/${SERIES.id}`],
    ["Season 1", `#/item/${SEASON_1.id}`],
  ]);
  fireEvent.keyDown(menu, { key: "Escape" });
  expect(screen.getByText("S1 E1 · 1990 · 47 min")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(at()).toBe(`item/${SEASON_1.id}`));
});

test("tiles and the hero show how far an item was watched, and a check once it was", async () => {
  const seen = item("7", "Stalker", { played: true });
  fakeHost([LIBRARY], {
    answer: (_target, op, args) =>
      op === "media.library.home"
        ? [{ id: "resume", title: "Continue watching", items: [FILM, seen] }]
        : op === "media.library.detail" && (args as Args).item === seen.id
          ? { item: seen }
          : op === "media.library.browse"
            ? { source: LIB, items: [] }
            : null,
  });
  const { unmount } = render(<Routed />);

  const hero = await screen.findByRole("region", { name: "The 400 Blows" });
  const tile = screen.getByRole("button", { name: /^The 400 Blows/ });
  expect(
    within(hero!).getByRole("progressbar", { name: "Progress" }),
  ).toBeTruthy();
  expect(
    within(tile!).getByRole("progressbar", { name: "Progress" }),
  ).toBeTruthy();
  expect(within(tile!).queryByRole("img", { name: "Watched" })).toBeNull();
  const played = screen.getByRole("button", { name: /^Watched Stalker/ });
  expect(within(played).getByRole("img", { name: "Watched" })).toBeTruthy();
  expect(within(played).queryByRole("progressbar")).toBeNull();
  unmount();

  render(<Routed start={["item", seen.id]} />);
  await screen.findByRole("heading", { name: "Stalker" });
  expect(screen.getByRole("img", { name: "Watched" })).toBeTruthy();
});

test("with no player to play on, Play says to choose one", async () => {
  const ops: string[] = [];
  const host = fakeHost([LIBRARY], {
    answer: (_target, op) => {
      ops.push(op);
      if (op === "media.library.home")
        return [{ id: "resume", title: "Continue watching", items: [FILM] }];
      return op === "media.library.browse" ? { source: LIB, items: [] } : null;
    },
  });
  render(<Routed />);

  const hero = await screen.findByRole("region", { name: "The 400 Blows" });
  fireEvent.click(
    within(hero).getByRole("button", { name: "Resume from 20:00" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Play The 400 Blows" }));
  expect(host.notices).toEqual([
    "Choose a player first.",
    "Choose a player first.",
  ]);
  expect(ops).not.toContain("media.player.play");
});

test("a film resumes where it was left or plays from the start", async () => {
  const { ops } = hub("guest");
  render(<Routed start={["item", FILM.id]} />);

  expect(
    await screen.findByRole("heading", { name: "The 400 Blows" }),
  ).toBeTruthy();
  expect(screen.getByText("1959 · 1 h 39 min · 8.1/10 · Drama")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Resume from 20:00" }));
  fireEvent.click(screen.getByRole("button", { name: "From the start" }));
  expect(ops("media.player.play")).toEqual([
    { target: "screen.tv", item: FILM.id, resume: true },
    { target: "screen.tv", item: FILM.id, resume: false },
  ]);
});

test("marking a film watched asks again, and it can be unmarked", async () => {
  const { ops } = hub();
  render(<Routed start={["item", FILM.id]} />);

  fireEvent.click(await screen.findByRole("button", { name: "Mark watched" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Mark unwatched" }),
  );
  await screen.findByRole("button", { name: "Mark watched" });
  expect(ops("jellyfin.library.set_played")).toEqual([
    { item: FILM.id, played: true },
    { item: FILM.id, played: false },
  ]);
  expect(ops("media.library.detail")).toHaveLength(3);
});

test("a library counts its films, and its sort, order and filter live in the route in place", async () => {
  const { ops } = hub();
  render(<Routed start={["library", FILMS.id]} />);

  expect(await screen.findByText("2 films")).toBeTruthy();
  expect(screen.getByText("1 of 2")).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("button", { name: "Sort: Title" }), {
    key: "Enter",
  });
  fireEvent.click(
    await screen.findByRole("menuitemradio", { name: "Date added" }),
  );
  await waitFor(() => expect(at()).toBe(`library/${FILMS.id}/added`));
  fireEvent.click(screen.getByRole("button", { name: "Reverse order" }));
  await waitFor(() => expect(at()).toBe(`library/${FILMS.id}/added/reverse`));
  expect(
    screen
      .getByRole("button", { name: "Reverse order" })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Unwatched" }));
  expect(await screen.findByText("1 film")).toBeTruthy();
  expect(at()).toBe(`library/${FILMS.id}/added/reverse/unwatched`);
  expect(
    ops("media.library.browse").filter((a) => a.node === FILMS.id),
  ).toEqual([
    { node: FILMS.id, sort: "title" },
    { node: FILMS.id, sort: "added" },
    { node: FILMS.id, sort: "added", reverse: true },
    { node: FILMS.id, sort: "added", reverse: true, unwatched: true },
  ]);

  // Each change took the entry's place: Back leaves the library.
  fireEvent.click(screen.getByRole("button", { name: "Aguirre" }));
  await screen.findByRole("heading", { name: "Aguirre" });
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() =>
    expect(at()).toBe(`library/${FILMS.id}/added/reverse/unwatched`),
  );
  expect(
    screen
      .getByRole("button", { name: "Unwatched" })
      .getAttribute("aria-pressed"),
  ).toBe("true");
});

test("Back from a film shows the library as the person left it, with no new call", async () => {
  const { ops } = hub();
  render(<Routed start={["library", FILMS.id]} />);

  fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
  fireEvent.click(await screen.findByRole("button", { name: "Aguirre" }));
  await screen.findByRole("heading", { name: "Aguirre" });
  expect(
    screen.getByRole("navigation", { name: "Where you are" }).textContent,
  ).toBe("FilmsAguirre");
  const asked = ops("media.library.browse").length;

  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByRole("button", { name: "Aguirre" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /^The 400 Blows/ })).toBeTruthy();
  expect(screen.getByText("2 of 2")).toBeTruthy();
  expect(ops("media.library.browse")).toHaveLength(asked);
});

test("the search shows hits as the person types, and its results by kind", async () => {
  const { ops } = hub();
  render(<Routed />);

  const field = await screen.findByRole("combobox", {
    name: "Search films and shows",
  });
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: "tw" } });
  expect(
    await screen.findByRole("option", { name: /^Twin Peaks/ }),
  ).toBeTruthy();
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() => expect(at()).toBe("search/tw"));

  expect(
    await screen.findByRole("heading", { name: "Results for “tw”" }),
  ).toBeTruthy();
  // All: a shelf of each kind that found something.
  expect(await screen.findByRole("heading", { name: "Films" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Shows" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Collections" })).toBeNull();
  expect(screen.getByRole("radio", { name: "Films 2" })).toBeTruthy();
  const films = screen
    .getByRole("heading", { name: "Films" })
    .closest("section")!;
  fireEvent.click(within(films).getByRole("button", { name: "See all" }));
  await waitFor(() => expect(at()).toBe("search/tw/movie"));
  expect(
    screen.getByRole("radio", { name: "Films 2" }).getAttribute("aria-checked"),
  ).toBe("true");
  expect(await screen.findByText("2 of 2")).toBeTruthy();

  fireEvent.click(screen.getByRole("radio", { name: "Episodes 1" }));
  await waitFor(() => expect(at()).toBe("search/tw/episode"));
  expect(
    await screen.findByRole("button", { name: /^Watched Pilot/ }),
  ).toBeTruthy();
  expect(
    ops("media.library.search").map((a) => a.kinds ?? "every kind"),
  ).toEqual(["every kind", ["movie"], ["series"], ["episode"], ["collection"]]);
});

test("the card shows the first shelf; a tile opens its item in the page, More the shelf", async () => {
  hub();
  const openPage = vi.fn();
  render(
    <OpenPageContext.Provider value={openPage}>
      <Card ui={JellyfinUi} id={LIB} />
    </OpenPageContext.Provider>,
  );

  expect(
    await screen.findByRole("heading", { name: "Continue watching" }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /The 400 Blows/ }));
  fireEvent.click(screen.getByRole("button", { name: "See all" }));
  expect(openPage.mock.calls).toEqual([
    ["library", ["item", FILM.id]],
    ["library", ["browse", `${LIB}:resume`]],
  ]);
});

test("a page whose library this device does not see says so", () => {
  fakeHost(PLAYERS, { role: "guest" });
  render(<Routed />);
  expect(
    screen.getByText("This library is not shared with this device."),
  ).toBeTruthy();
});

test("a collection's contents: See all browses the whole of it", async () => {
  const box = item("c", "Truffaut", {
    kind: "collection",
    playable: false,
    browsable: true,
  });
  const node = `${LIB}:item:${"c".repeat(32)}`;
  fakeHost([LIBRARY], {
    answer: (_target, op) =>
      op === "media.library.detail"
        ? {
            item: box,
            sections: [
              { id: "contents", title: "Contents", items: [FILM], node },
            ],
          }
        : op === "media.library.browse"
          ? { source: LIB, items: [] }
          : null,
  });
  const { unmount } = render(<Routed start={["item", box.id]} />);
  fireEvent.click(await screen.findByRole("button", { name: "See all" }));
  expect(at()).toBe(`browse/${node}`);
  unmount();

  // Linked from outside, the contents still go back to the collection.
  render(<Routed start={["browse", node]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Back" }));
  await waitFor(() => expect(at()).toBe(`item/${box.id}`));
});
