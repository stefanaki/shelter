import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { OpenPageContext, type MediaDetail, type MediaItem, type MediaSection, type PageOut } from "@shelter/sdk";
import { Card, entity, fakeHost, MemoryRoute } from "@shelter/sdk/testing";
import { afterEach, expect, test, vi } from "vitest";
import JellyfinUi from "./index";

/** From md, where the player picker's list is a popover. */
function desktop() {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) => ({ matches: query === "(min-width: 768px)", media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList,
  );
}

afterEach(() => vi.restoreAllMocks());

const LIB = "jellyfin.library";
const PAGE: PageOut = { id: LIB, connection: "jellyfin", title: "Jellyfin", icon: "film", entities: [LIB], queries: [] };
const id = (n: string) => `${LIB}:item:${n.repeat(32)}`;
const item = (n: string, title: string, extra: Partial<MediaItem> = {}): MediaItem => ({
  id: id(n),
  source: LIB,
  kind: "movie",
  title,
  playable: true,
  browsable: false,
  ...extra,
});

const FILM = item("1", "The 400 Blows", { subtitle: "1959", duration: 5940, resume: 1200, backdrop: `${"1".repeat(32)}/Backdrop/0` });
const SERIES = item("2", "Twin Peaks", { kind: "series", playable: false, browsable: true });
const episode = (n: string, title: string, code: string, extra: Partial<MediaItem> = {}) =>
  item(n, title, { kind: "episode", subtitle: `${code} · Twin Peaks`, duration: 2820, ...extra });
const PILOT = episode("3", "Pilot", "S1 E1", { played: true });
const TRACES = episode("4", "Traces to Nowhere", "S1 E2");
const RETURN = episode("5", "My Log Has a Message for You", "S2 E1");

const HOME: MediaSection[] = [
  { id: "resume", title: "Continue watching", items: [FILM], node: `${LIB}:resume` },
  { id: "latest:v", title: "Recently added in Shows", items: [SERIES], node: `${LIB}:view:${"9".repeat(32)}` },
];

function detailOf(item: string, played: Set<string>): MediaDetail {
  const mark = (i: MediaItem) => ({ ...i, played: played.has(i.id) || i.played });
  if (item === SERIES.id) {
    return {
      item: mark(SERIES),
      overview: "An FBI agent comes to a logging town.",
      year: 1990,
      sections: [
        { id: "nextup", title: "Next up", items: [TRACES] },
        { id: `season:${"6".repeat(32)}`, title: "Season 1", items: [PILOT, TRACES] },
        { id: `season:${"7".repeat(32)}`, title: "Season 2", items: [RETURN] },
      ],
    };
  }
  return { item: mark(FILM), overview: "A boy in Paris.", year: 1959, genres: ["Drama"], rating: 8.1, people: [{ name: "François Truffaut", role: "Director" }] };
}

const PLAYERS = [
  entity("screen.tv", "media_player", { state: "idle" }, { name: "Living room TV", connection: "screen", capabilities: ["stream"] }),
  entity("screen.bedroom", "media_player", { state: "idle" }, { name: "Bedroom TV", connection: "screen", capabilities: ["stream"] }),
];

function hub(role: "owner" | "guest" = "owner") {
  const sent: { action: string; args: Record<string, unknown> }[] = [];
  const played = new Set<string>();
  const host = fakeHost([entity(LIB, "media_source", {}, { name: "Jellyfin", connection: "jellyfin", capabilities: ["browse", "search", "stream"] }), ...PLAYERS], {
    role,
    pages: [PAGE],
    answer(action, args) {
      sent.push({ action, args });
      if (action === "media.home") return HOME;
      if (action === "media.detail") return detailOf(String(args.item), played);
      if (action === "jellyfin.set_played") {
        if (args.played) played.add(String(args.item));
        else played.delete(String(args.item));
        return null;
      }
      return null;
    },
  });
  return { host, sent, ops: (name: string) => sent.filter((s) => s.action === name).map((s) => s.args) };
}

/** The page under a route that moves as the page navigates. */
function Routed({ start = [] }: { start?: string[] }) {
  return <MemoryRoute start={start}>{JellyfinUi.page({ page: LIB })}</MemoryRoute>;
}

test("home, then a series, a season and an episode played on the screen chosen", async () => {
  desktop();
  const { ops } = hub();
  render(<Routed />);

  expect(await screen.findAllByRole("button", { name: /The 400 Blows/ })).toHaveLength(2); // the hero and its tile
  fireEvent.click(screen.getByRole("button", { name: "Twin Peaks" }));

  expect(await screen.findByRole("heading", { name: "Twin Peaks" })).toBeTruthy();
  expect(ops("media.detail")).toEqual([{ source: LIB, item: SERIES.id }]);
  // The next episode is highlighted, in the season that opens first.
  const first = screen.getByRole("list", { name: "Season 1" });
  expect(within(first).getAllByRole("listitem")[1]!.textContent).toContain("Next up");

  fireEvent.mouseDown(screen.getByRole("tab", { name: "Season 2" }));
  const second = await screen.findByRole("list", { name: "Season 2" });
  fireEvent.click(screen.getByRole("button", { name: /^Living room TV/ }));
  fireEvent.click(screen.getByRole("radio", { name: "Bedroom TV" }));
  fireEvent.click(within(second).getByRole("button", { name: `Play ${RETURN.title}` }));
  expect(ops("media.play")).toEqual([{ player: "screen.bedroom", item: RETURN.id, resume: true }]);
});

test("tiles and the hero show how far an item was watched, and a check once it was", async () => {
  const seen = item("6", "Stalker", { played: true, backdrop: `${"6".repeat(32)}/Backdrop/0` });
  fakeHost([entity(LIB, "media_source", {}, { connection: "jellyfin" })], {
    pages: [PAGE],
    answer: (action, args) =>
      action === "media.home"
        ? [{ id: "resume", title: "Continue watching", items: [FILM, seen] }]
        : action === "media.detail" && args.item === seen.id
          ? { item: seen }
          : null,
  });
  const { unmount } = render(<Routed />);

  const [hero, tile] = await screen.findAllByRole("button", { name: /The 400 Blows/ });
  expect(within(hero!).getByRole("progressbar", { name: "Progress" })).toBeTruthy();
  expect(within(tile!).getByRole("progressbar", { name: "Progress" })).toBeTruthy();
  expect(within(tile!).queryByRole("img", { name: "Watched" })).toBeNull();
  const played = screen.getByRole("button", { name: /Stalker/ });
  expect(within(played).getByRole("img", { name: "Watched" })).toBeTruthy();
  expect(within(played).queryByRole("progressbar")).toBeNull();
  unmount();

  render(<Routed start={["item", seen.id]} />);
  const heading = await screen.findByRole("heading", { name: "Stalker" });
  expect(within(heading.parentElement!).getByRole("img", { name: "Watched" })).toBeTruthy();
});

test("a film resumes where it was left or plays from the start", async () => {
  const { ops } = hub("guest");
  render(<Routed start={["item", FILM.id]} />);

  expect(await screen.findByRole("heading", { name: "The 400 Blows" })).toBeTruthy();
  expect(screen.getByText("1 h 39 min · 8.1/10 · Drama")).toBeTruthy(); // the hero shows the year
  fireEvent.click(screen.getByRole("button", { name: "Resume from 20:00" }));
  fireEvent.click(screen.getByRole("button", { name: "From the start" }));
  expect(ops("media.play")).toEqual([
    { player: "screen.tv", item: FILM.id, resume: true },
    { player: "screen.tv", item: FILM.id, resume: false },
  ]);
});

test("marking a film watched asks again, and it can be unmarked", async () => {
  const { ops } = hub();
  render(<Routed start={["item", FILM.id]} />);

  fireEvent.click(await screen.findByRole("button", { name: "Mark watched" }));
  fireEvent.click(await screen.findByRole("button", { name: "Mark unwatched" }));
  await screen.findByRole("button", { name: "Mark watched" });
  expect(ops("jellyfin.set_played")).toEqual([
    { source: LIB, item: FILM.id, played: true },
    { source: LIB, item: FILM.id, played: false },
  ]);
  expect(ops("media.detail")).toHaveLength(3);
});

test("libraries list their items a page at a time, and search shows what it found", async () => {
  const shows = `${LIB}:view:${"9".repeat(32)}`;
  const films = `${LIB}:view:${"8".repeat(32)}`;
  const sent: Record<string, unknown>[] = [];
  fakeHost([entity(LIB, "media_source", {}, { connection: "jellyfin" })], {
    pages: [PAGE],
    answer(action, args) {
      sent.push({ action, ...args });
      if (action === "media.search") return { source: LIB, items: [FILM] };
      if (args.node === undefined) {
        const lib = (n: string, title: string) => ({ id: n, source: LIB, kind: "folder", title, browsable: true, playable: false });
        return { source: LIB, items: [lib(`${LIB}:latest`, "Recently added"), lib(films, "Films"), lib(shows, "Shows")] };
      }
      if (args.node === shows) return { source: LIB, items: [SERIES] };
      return args.cursor ? { source: LIB, items: [item("a", "Aguirre")] } : { source: LIB, items: [FILM], next: "60" };
    },
  });
  render(<Routed start={["libraries"]} />);

  expect(await screen.findByRole("button", { name: /The 400 Blows/ })).toBeTruthy();
  expect(screen.queryByRole("radio", { name: "Recently added" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByRole("button", { name: "Aguirre" })).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Shows" }));
  expect(await screen.findByRole("button", { name: "Twin Peaks" })).toBeTruthy();

  fireEvent.mouseDown(screen.getByRole("tab", { name: "Search" }));
  const field = await screen.findByRole("searchbox", { name: "Search" });
  fireEvent.change(field, { target: { value: " blows " } });
  fireEvent.submit(field);
  expect(await screen.findByRole("button", { name: /The 400 Blows/ })).toBeTruthy();
  expect(sent.filter((s) => s.action !== "media.browse")).toEqual([{ action: "media.search", source: LIB, query: "blows" }]);
  expect(sent.filter((s) => s.action === "media.browse").map((s) => s.cursor ?? s.node ?? "top")).toEqual(["top", films, "60", shows]);
});

test("a library's sort and unwatched filter ask media.browse with them, and live in the route", async () => {
  const films = `${LIB}:view:${"8".repeat(32)}`;
  const shows = `${LIB}:view:${"9".repeat(32)}`;
  const sent: Record<string, unknown>[] = [];
  fakeHost([entity(LIB, "media_source", {}, { connection: "jellyfin" })], {
    pages: [PAGE],
    answer(action, args) {
      if (action !== "media.browse") return null;
      if (args.node === undefined) {
        const lib = (n: string, title: string) => ({ id: n, source: LIB, kind: "folder", title, browsable: true, playable: false });
        return { source: LIB, items: [lib(films, "Films"), lib(shows, "Shows")] };
      }
      sent.push(args);
      return { source: LIB, items: args.unwatched ? [item("a", "Aguirre")] : [FILM] };
    },
  });
  const { unmount } = render(<Routed start={["libraries"]} />);

  expect(await screen.findByRole("button", { name: /The 400 Blows/ })).toBeTruthy();
  expect(screen.getByRole("radio", { name: "A–Z" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(screen.getByRole("radio", { name: "Date added" }));
  await waitFor(() => expect(sent).toHaveLength(2));
  fireEvent.click(screen.getByRole("switch", { name: "Unwatched only" }));
  expect(await screen.findByRole("button", { name: "Aguirre" })).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Shows" }));
  await waitFor(() => expect(sent).toHaveLength(4));
  expect(sent).toEqual([
    { source: LIB, node: films, sort: "title" },
    { source: LIB, node: films, sort: "added" },
    { source: LIB, node: films, sort: "added", unwatched: true },
    { source: LIB, node: shows, sort: "added", unwatched: true },
  ]);
  unmount();

  // Back to the place: the same library, sort and filter.
  render(<Routed start={["libraries", films, "rating", "unwatched"]} />);
  expect(await screen.findByRole("button", { name: "Aguirre" })).toBeTruthy();
  expect(screen.getByRole("radio", { name: "Rating" }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("switch", { name: "Unwatched only" }).getAttribute("aria-checked")).toBe("true");
  expect(sent.at(-1)).toEqual({ source: LIB, node: films, sort: "rating", unwatched: true });
});

test("the card shows the first shelf; a tile opens its item in the page, More the shelf", async () => {
  hub();
  const openPage = vi.fn();
  render(
    <OpenPageContext.Provider value={openPage}>
      <Card ui={JellyfinUi} id={LIB} />
    </OpenPageContext.Provider>,
  );

  expect(await screen.findByRole("heading", { name: "Continue watching" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /The 400 Blows/ }));
  fireEvent.click(screen.getByRole("button", { name: "See all" }));
  expect(openPage.mock.calls).toEqual([
    [LIB, ["item", FILM.id]],
    [LIB, ["browse", `${LIB}:resume`]],
  ]);
});

test("a page whose library this device does not see says so", async () => {
  const { host } = hub("guest");
  act(() => host.setPages([{ ...PAGE, entities: [] }]));
  render(<Routed />);
  await waitFor(() => expect(screen.getByText("This library is not shared with this device.")).toBeTruthy());
});

test("a collection's contents: See all browses the whole of it", async () => {
  const box = item("c", "Truffaut", { kind: "collection", playable: false, browsable: true });
  const node = `${LIB}:item:${"c".repeat(32)}`;
  fakeHost([entity(LIB, "media_source", {}, { connection: "jellyfin" })], {
    pages: [PAGE],
    answer: (action) => (action === "media.detail" ? { item: box, sections: [{ id: "contents", title: "Contents", items: [FILM], node }] } : null),
  });
  render(<Routed start={["item", box.id]} />);
  fireEvent.click(await screen.findByRole("button", { name: "See all" }));
  expect(document.querySelector("[data-path]")?.getAttribute("data-path")).toBe(`browse/${node}`);
});
