import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EntityOut } from "../api.gen";
import type { MediaItem, MediaPage } from "../v1";
import { handleBack } from "../back";
import { fakeHost } from "../testing";
import { MediaBrowser } from "./MediaBrowser";
import { NowPlayingBar } from "./NowPlaying";

const LIB = "jellyfin.library";
const item = (id: string, title: string, extra: Partial<MediaItem> = {}): MediaItem => ({
  id: `${LIB}:${id}`,
  source: LIB,
  kind: "movie",
  title,
  playable: true,
  browsable: false,
  ...extra,
});
const PAGES: Record<string, MediaPage> = {
  root: {
    source: LIB,
    items: [item("view:movies", "Movies", { kind: "folder", playable: false, browsable: true })],
  },
  [`${LIB}:view:movies`]: {
    source: LIB,
    title: "Movies",
    items: [
      item("item:a", "The 400 Blows", { subtitle: "1959", resume: 600, duration: 5940, image: "a/Primary/1" }),
      item("item:b", "Aguirre", { played: true }),
    ],
    next: "60",
  },
};

function entity(id: string, type: string, caps: string[], value: Record<string, unknown> = {}): EntityOut {
  return {
    id,
    plugin: id.split(".")[0]!,
    connection: id.split(".")[0]!,
    type,
    name: id === "screen.tv" ? "TV" : id,
    capabilities: caps,
    options: {},
    guests: false,
    state: { value, status: "live", at: 0 },
  };
}

let calls: { action: string; args: Record<string, unknown> }[] = [];
let host: ReturnType<typeof fakeHost>;

beforeEach(() => {
  calls = [];
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ default_players: { [LIB]: "screen.tv" } }), { status: 200 }),
  );
  host = fakeHost(
    [
      entity(LIB, "media_source", ["browse", "search", "stream"]),
      entity("spotify.pc", "media_player", ["play"]), // can't play Jellyfin
      entity("other.box", "media_player", ["play", "stream"], { state: "idle" }),
      entity("screen.tv", "media_player", ["play", "stream"], { state: "off" }),
    ],
    {
      answer(action, args) {
        calls.push({ action, args });
        if (action === "media.browse") return PAGES[(args.node as string) ?? "root"];
        if (action === "media.search")
          return { source: LIB, items: [item("item:x", `Hit for ${String(args.query)}`)] };
        return null;
      },
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("browse into a library, see progress and played marks, step back", async () => {
  const { container } = render(<MediaBrowser source={LIB} surface="mobile" />);
  fireEvent.click(await screen.findByText("Movies"));
  expect(await screen.findByText("The 400 Blows")).toBeTruthy();
  expect(container.querySelector(".media-progress span")?.getAttribute("style")).toContain("10.1%");
  expect(container.querySelector(".media-played")).toBeTruthy();
  const img = container.querySelector(".media-poster img");
  expect(img?.getAttribute("src")).toBe("/api/media/images/jellyfin.library/a/Primary/1?w=240");
  expect(screen.getByText("More")).toBeTruthy();

  act(() => void handleBack()); // the TV's Back: out of the folder
  expect(await screen.findByText("Movies")).toBeTruthy();
  let handled = true;
  act(() => {
    handled = handleBack();
  });
  expect(handled).toBe(false); // at the top: the shell's turn
});

test("play from the sheet: resume or start over, on the default player", async () => {
  render(<MediaBrowser source={LIB} surface="mobile" />);
  fireEvent.click(await screen.findByText("Movies"));
  fireEvent.click(await screen.findByText("The 400 Blows"));
  // Only players that can stream Jellyfin are offered; the configured default is picked.
  await waitFor(() =>
    expect(screen.getAllByRole("button", { pressed: true }).map((c) => c.textContent)).toContain("TV"),
  );
  expect(screen.queryByText("spotify.pc")).toBeNull();

  fireEvent.click(screen.getByText("Resume from 10:00"));
  await waitFor(() => expect(calls.at(-1)?.action).toBe("media.play"));
  expect(calls.at(-1)?.args).toEqual({ player: "screen.tv", item: `${LIB}:item:a`, resume: true });

  fireEvent.click(screen.getByText("The 400 Blows"));
  fireEvent.click(await screen.findByText("other.box"));
  fireEvent.click(screen.getByText("From the start"));
  await waitFor(() => expect(calls.at(-1)?.args).toEqual({ player: "other.box", item: `${LIB}:item:a`, resume: false }));
});

test("search", async () => {
  const { container } = render(<MediaBrowser source={LIB} surface="mobile" />);
  await screen.findByText("Movies");
  const input = container.querySelector("input")!;
  fireEvent.change(input, { target: { value: "paris" } });
  fireEvent.submit(container.querySelector("form")!);
  expect(await screen.findByText("Hit for paris")).toBeTruthy();
  expect(calls.at(-1)).toEqual({ action: "media.search", args: { source: LIB, query: "paris" } });
});

test("the phone's now-playing bar follows the playing player", () => {
  const { container } = render(<NowPlayingBar />);
  expect(container.querySelector(".np-bar")).toBeNull();
  act(() =>
    host.setValue("screen.tv", { state: "playing", item: item("item:a", "The 400 Blows"), position: 10, duration: 100 }),
  );
  expect(container.querySelector(".np-bar")?.textContent).toContain("The 400 Blows");
  expect(container.textContent).toContain("on TV");
  fireEvent.click(container.querySelector(".np-bar")!);
  expect(screen.getByRole("dialog").textContent).toContain("The 400 Blows"); // the full controls
});

test("Enter in the search field searches (the TV's on-screen keyboard sends Enter)", async () => {
  const { container } = render(<MediaBrowser source={LIB} surface="tv" />);
  await screen.findByText("Movies");
  const input = container.querySelector("input")!;
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "blows" } });
  fireEvent.keyDown(input, { key: "Enter", keyCode: 13 });
  expect(await screen.findByText("Hit for blows")).toBeTruthy();
});
