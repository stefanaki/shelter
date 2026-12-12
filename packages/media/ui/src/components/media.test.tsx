import {
  entity,
  fakeHost,
  fakeScreen,
  recordingHost,
} from "@shelter/sdk/testing";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { useHubQuery, useMediaDetail, useMediaHome } from "../queries";
import { mediaClient } from "../testing";
import type {
  MediaItem,
  MediaPage,
  MediaSection,
  PlayerFeatures,
} from "../types.gen";
import { MediaArt } from "./MediaArt";
import { MediaPeople } from "./MediaPeople";
import { MediaGrid, MediaRow } from "./MediaTiles";
import { NowPlaying } from "./NowPlaying";
import { PlayerControls } from "./PlayerControls";
import { PlayerPicker, usePlayerPick } from "./PlayerPicker";
import { SeekBar } from "./SeekBar";
import { TrackList } from "./TrackList";
import { VolumeControl } from "./VolumeControl";

const LIB = "jellyfin.library";
const item = (
  id: string,
  title: string,
  extra: Partial<MediaItem> = {},
): MediaItem => ({
  id: `${LIB}:${id}`,
  source: LIB,
  kind: "movie",
  title,
  playable: true,
  ...extra,
});
const PLAYER = "spotify.pc";
const playing = (extra: Record<string, unknown> = {}) => ({
  state: "playing",
  position: 60,
  position_at: 0,
  duration: 200,
  volume: 40,
  item: item("item:a", "So What", { kind: "track", subtitle: "Miles Davis" }),
  ...extra,
});
const player = (
  value: Record<string, unknown>,
  features: PlayerFeatures = {},
) =>
  entity(
    PLAYER,
    "media.player",
    { ...value, features },
    { name: "Desk speakers" },
  );

describe("MediaArt", () => {
  it("draws the item's image through the image route, else its kind's icon", () => {
    fakeHost();
    const { container, rerender } = render(
      <MediaArt item={item("item:a", "Film", { image: "a/Primary/1" })} />,
      { wrapper: mediaClient() },
    );
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      `/c/media/image/${LIB}/a/Primary/1?w=192`,
    );
    rerender(
      <MediaArt
        item={item("item:a", "Film", {
          image: "a/Primary/1",
          backdrop: "a/Backdrop/0",
        })}
        backdrop
        shape="wide"
      />,
    );
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      `/c/media/image/${LIB}/a/Backdrop/0?w=512`,
    );
    rerender(<MediaArt item={item("item:a", "Film")} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).toBeTruthy();
  });

  it("draws its kind's icon while no media connection runs", () => {
    fakeHost();
    const { container } = render(
      <MediaArt item={item("item:a", "Film", { image: "a/Primary/1" })} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).toBeTruthy();
  });

  it("draws no mark of its own for a played, started item; a plugin's overlay goes over the art", () => {
    fakeHost();
    const film = item("item:a", "Film", {
      played: true,
      resume: 30,
      duration: 120,
    });
    const { container, rerender } = render(<MediaArt item={film} />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(container.firstElementChild?.children).toHaveLength(1);
    rerender(<MediaArt item={film} overlay={<span>Seen</span>} />);
    expect(screen.getByText("Seen").parentElement?.parentElement).toBe(
      container.firstElementChild,
    );
  });
});

describe("MediaRow and MediaGrid", () => {
  const items = [
    item("item:a", "The 400 Blows", { subtitle: "1959" }),
    item("item:b", "Aguirre"),
  ];

  it("a tile reports its item, and See all browses the rest", () => {
    fakeHost();
    const onSelect = vi.fn();
    const onMore = vi.fn();
    render(
      <MediaRow
        title="Continue watching"
        items={items}
        onSelect={onSelect}
        onMore={onMore}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Continue watching" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Aguirre/ }));
    fireEvent.click(screen.getByRole("button", { name: "See all" }));
    expect(onSelect).toHaveBeenCalledWith(items[1]);
    expect(onMore).toHaveBeenCalledOnce();
  });

  it("draws the overlay for each tile's item, in a shelf and in a grid", () => {
    fakeHost();
    const overlay = (i: MediaItem) => <span>{`mark ${i.title}`}</span>;
    const { rerender } = render(
      <MediaRow items={items} onSelect={() => undefined} overlay={overlay} />,
    );
    expect(
      within(screen.getByRole("button", { name: /Aguirre/ })).getByText(
        "mark Aguirre",
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByRole("button", { name: /400 Blows/ })).getByText(
        "mark The 400 Blows",
      ),
    ).toBeTruthy();
    rerender(
      <MediaGrid items={items} onSelect={() => undefined} overlay={overlay} />,
    );
    expect(
      within(screen.getByRole("button", { name: /Aguirre/ })).getByText(
        "mark Aguirre",
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByRole("button", { name: /400 Blows/ })).getByText(
        "mark The 400 Blows",
      ),
    ).toBeTruthy();
  });
});

describe("a tile's play button", () => {
  const items = [
    item("item:a", "The 400 Blows"),
    item("item:b", "Antoine Doinel", { kind: "collection", playable: false }),
  ];

  it("plays a playable item in a shelf and in a grid, and opens nothing", () => {
    fakeHost();
    const onPlay = vi.fn();
    const onSelect = vi.fn();
    const { rerender } = render(
      <MediaRow items={items} onSelect={onSelect} onPlay={onPlay} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Play The 400 Blows" }));
    // A collection is not playable: it has no button.
    expect(
      screen.queryByRole("button", { name: "Play Antoine Doinel" }),
    ).toBeNull();
    rerender(<MediaGrid items={items} onSelect={onSelect} onPlay={onPlay} />);
    fireEvent.click(screen.getByRole("button", { name: "Play The 400 Blows" }));
    expect(onPlay.mock.calls).toEqual([[items[0]], [items[0]]]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("is not there without onPlay", () => {
    fakeHost();
    render(<MediaRow items={items} onSelect={() => undefined} />);
    expect(screen.queryByRole("button", { name: /^Play / })).toBeNull();
  });
});

describe("MediaPeople", () => {
  it("draws each person's face, name and role; a face it has no picture for is a glyph", () => {
    fakeHost();
    const { container } = render(
      <MediaPeople
        source={LIB}
        title="Cast and crew"
        people={[
          { name: "Jean-Pierre Léaud", role: "Antoine", image: "p1/Primary/0" },
          { name: "François Truffaut", role: "Director" },
        ]}
      />,
      { wrapper: mediaClient() },
    );
    expect(screen.getByRole("heading", { name: "Cast and crew" })).toBeTruthy();
    // Nothing in it takes focus, so the shelf itself does: the keyboard can scroll it.
    expect(screen.getByRole("region", { name: "Cast and crew" }).tabIndex).toBe(
      0,
    );
    const people = screen.getAllByRole("listitem");
    expect(people.map((p) => p.textContent)).toEqual([
      "Jean-Pierre LéaudAntoine",
      "François TruffautDirector",
    ]);
    expect(
      [...container.querySelectorAll("img")].map((i) => i.getAttribute("src")),
    ).toEqual([`/c/media/image/${LIB}/p1/Primary/0?w=160`]);
  });

  it("draws nothing for no one", () => {
    fakeHost();
    const { container } = render(
      <MediaPeople source={LIB} title="Cast and crew" people={[]} />,
    );
    expect(container.textContent).toBe("");
  });
});

describe("TrackList", () => {
  const tracks = [
    item("t:1", "So What", {
      kind: "track",
      subtitle: "Miles Davis",
      duration: 562,
    }),
    item("t:2", "Blue in Green", { kind: "track", duration: 337 }),
    item("t:3", "Gone", { kind: "track", playable: false }),
  ];

  it("plays a pressed track, marks the one playing and draws the row actions", () => {
    fakeHost();
    const onPlay = vi.fn();
    render(
      <TrackList
        items={tracks}
        current={tracks[1]!.id}
        onPlay={onPlay}
        actions={(t) => <button type="button">Queue {t.title}</button>}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^So What/ }));
    expect(onPlay).toHaveBeenCalledWith(tracks[0]);
    expect(screen.getByText("9:22")).toBeTruthy();
    expect(
      screen
        .getByRole("img", { name: "Playing" })
        .closest("tr")
        ?.getAttribute("aria-current"),
    ).toBe("true");
    expect(
      (screen.getByRole("button", { name: "Gone" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Queue Blue in Green" }),
    ).toBeTruthy();
  });
});

describe("SeekBar", () => {
  it("seeks a player that can, showing the new position at once", () => {
    const host = recordingHost([player(playing(), { seek: true })]);
    render(<SeekBar entity={host.entity(PLAYER)} />);
    expect(screen.getByText("3:20")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("slider", { name: "Position" }), {
      key: "End",
    });
    expect(host.sent).toEqual([
      { target: PLAYER, op: "media.player.seek", args: { position: 200 } },
    ]);
    expect(host.entity(PLAYER).state?.value?.position).toBe(200);
  });

  it("only shows the position of a player that cannot seek, and nothing without a length", () => {
    const host = recordingHost([player(playing())]);
    const { container, rerender } = render(
      <SeekBar entity={host.entity(PLAYER)} />,
    );
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.getByRole("progressbar", { name: "Position" })).toBeTruthy();
    act(() => host.setValue(PLAYER, playing({ duration: null })));
    rerender(<SeekBar entity={host.entity(PLAYER)} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("PlayerControls", () => {
  const ALL: PlayerFeatures = { seek: true, skip: true, stop: true };

  it("drives each button to its operation", () => {
    const host = recordingHost([player(playing(), ALL)]);
    const onStop = vi.fn();
    render(<PlayerControls entity={host.entity(PLAYER)} onStop={onStop} />);
    for (const name of [
      "Previous",
      "Back 10 seconds",
      "Pause",
      "Forward 10 seconds",
      "Next",
      "Stop",
    ]) {
      fireEvent.click(screen.getByRole("button", { name }));
    }
    expect(host.sent.map((s) => s.args)).toEqual([
      { command: "previous" },
      { position: 50 },
      { command: "toggle" },
      { position: 70 },
      { command: "next" },
      { command: "stop" },
    ]);
    expect(host.sent.map((s) => s.op)).toEqual([
      "media.player.control",
      "media.player.seek",
      "media.player.control",
      "media.player.seek",
      "media.player.control",
      "media.player.control",
    ]);
    expect(new Set(host.sent.map((s) => s.target))).toEqual(new Set([PLAYER]));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("offers shuffle and repeat only when the state has them, through the player's plugin", () => {
    const host = recordingHost([
      player(playing({ shuffle: false, repeat: "off" }), ALL),
    ]);
    const view = render(<PlayerControls entity={host.entity(PLAYER)} />);
    fireEvent.click(screen.getByRole("button", { name: "Shuffle" }));
    fireEvent.click(screen.getByRole("button", { name: "Repeat: off" }));
    expect(host.sent).toEqual([
      { target: PLAYER, op: "media.player.shuffle", args: { on: true } },
      { target: PLAYER, op: "media.player.repeat", args: { mode: "context" } },
    ]);
    view.rerender(<PlayerControls entity={host.entity(PLAYER)} />);
    expect(
      screen
        .getByRole("button", { name: "Shuffle" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Repeat: all" }));
    expect(host.sent.at(-1)).toEqual({
      target: PLAYER,
      op: "media.player.repeat",
      args: { mode: "track" },
    });

    view.rerender(<PlayerControls entity={host.entity(PLAYER)} compact />);
    expect(screen.queryByRole("button", { name: "Shuffle" })).toBeNull();
  });

  it("offers no shuffle or repeat when the state has neither", () => {
    const host = recordingHost([
      player(playing({ shuffle: null, repeat: null }), ALL),
    ]);
    render(<PlayerControls entity={host.entity(PLAYER)} />);
    expect(screen.queryByRole("button", { name: "Shuffle" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Repeat/ })).toBeNull();
  });

  it("offers nothing a player cannot do but play and pause", () => {
    const host = recordingHost([player(playing())]);
    render(<PlayerControls entity={host.entity(PLAYER)} />);
    expect(
      screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Pause"]);
  });
});

describe("VolumeControl", () => {
  it("sets the level and mutes", () => {
    const host = recordingHost([player(playing({ muted: false }))]);
    const view = render(<VolumeControl entity={host.entity(PLAYER)} />);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Volume" }), {
      key: "Home",
    });
    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    expect(host.sent).toEqual([
      { target: PLAYER, op: "media.player.volume", args: { level: 0 } },
      { target: PLAYER, op: "media.player.volume", args: { muted: true } },
    ]);
    view.rerender(<VolumeControl entity={host.entity(PLAYER)} />);
    expect(
      screen
        .getByRole("button", { name: "Unmute" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("has no mute on a player that cannot, and nothing without a volume", () => {
    const host = recordingHost([player(playing())]);
    const view = render(<VolumeControl entity={host.entity(PLAYER)} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("slider", { name: "Volume" })).toBeTruthy();
    view.rerender(<VolumeControl entity={player(playing({ volume: null }))} />);
    expect(view.container.innerHTML).toBe("");
  });
});

describe("PlayerPicker", () => {
  afterEach(() => vi.restoreAllMocks());

  function Pick({ onPlay }: { onPlay(player: string | null): void }) {
    const pick = usePlayerPick(LIB);
    return (
      <>
        <PlayerPicker {...pick} />
        <button type="button" onClick={() => onPlay(pick.player)}>
          Go
        </button>
      </>
    );
  }

  it("offers the players that can play the library's items, the first chosen", async () => {
    // From md the list is a popover, which closes at once in jsdom; the Drawer animates out.
    fakeScreen((query) => query === "(min-width: 768px)");
    fakeHost([
      entity(LIB, "media.library", { features: { streams: true } }),
      entity(
        "spotify.pc",
        "media.player",
        { state: "idle" },
        { name: "Desk speakers" },
      ),
      entity(
        "screen.tv",
        "media.player",
        { state: "off", features: { streams: true } },
        { name: "TV" },
      ),
      entity(
        "screen.room",
        "media.player",
        { state: "idle", features: { streams: true } },
        { name: "Bedroom" },
      ),
    ]);
    const onPlay = vi.fn();
    render(<Pick onPlay={onPlay} />);
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    fireEvent.click(screen.getByRole("button", { name: /^TV/ }));
    expect(
      screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label")),
    ).toEqual(["TV", "Bedroom"]);
    fireEvent.click(screen.getByRole("radio", { name: "Bedroom" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(onPlay.mock.calls).toEqual([["screen.tv"], ["screen.room"]]);
  });

  it("says when nothing can play them", () => {
    fakeHost([
      entity(LIB, "media.library"),
      entity("spotify.pc", "media.player", { state: "idle" }),
    ]);
    render(<Pick onPlay={() => undefined} />);
    expect(
      screen
        .getByRole("button", { name: "No players" })
        .hasAttribute("disabled"),
    ).toBe(true);
  });
});

describe("NowPlaying", () => {
  const TV = "screen.tv";
  const film = {
    state: "paused",
    position: 10,
    duration: 100,
    item: item("item:a", "The 400 Blows", { subtitle: "1959" }),
    audio_tracks: [
      { id: "a1", label: "French" },
      { id: "a2", label: "English" },
    ],
    audio_track: "a1",
    subtitles: [{ id: "s1", label: "English" }],
    subtitle: null,
  };

  it("shows what plays and where, and chooses the audio and subtitle tracks", () => {
    const host = recordingHost([
      entity(
        TV,
        "media.player",
        { ...film, features: { seek: true } },
        { name: "TV" },
      ),
    ]);
    render(
      <NowPlaying entity={host.entity(TV)}>
        <p>Queue</p>
      </NowPlaying>,
    );
    expect(screen.getByRole("heading", { name: "The 400 Blows" })).toBeTruthy();
    expect(screen.getByText("1959 · on TV")).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Position" })).toBeTruthy();
    expect(screen.getByText("Queue")).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Audio" })).getByRole(
        "radio",
        { name: "English" },
      ),
    );
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Subtitles" })).getByRole(
        "radio",
        { name: "English" },
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(host.sent).toEqual([
      {
        target: TV,
        op: "media.player.select_track",
        args: { kind: "audio", track: "a2" },
      },
      {
        target: TV,
        op: "media.player.select_track",
        args: { kind: "subtitle", track: "s1" },
      },
      { target: TV, op: "media.player.control", args: { command: "toggle" } },
    ]);
  });

  it("shows a camera live by its name, with no position, and stops it", () => {
    const camera = {
      state: "playing",
      stream_source: "webcam.desk",
      title: "Desk",
      features: { seek: true, stop: true },
    };
    const host = recordingHost([
      entity(TV, "media.player", camera, { name: "TV" }),
    ]);
    render(<NowPlaying entity={host.entity(TV)} />);
    expect(screen.getByRole("heading", { name: "Desk" })).toBeTruthy();
    expect(screen.getByText("on TV")).toBeTruthy();
    expect(screen.queryByRole("slider", { name: "Position" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Forward 10 seconds" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(host.sent).toEqual([
      { target: TV, op: "media.player.control", args: { command: "stop" } },
    ]);
  });

  it("moves the sound to another output", () => {
    const output = (id: string, name: string, active: boolean) =>
      entity(
        id,
        "media.audio_output",
        { active, connected: true, players: [TV] },
        { name },
      );
    const host = recordingHost([
      entity(TV, "media.player", film, { name: "TV" }),
      output("pipewire.hdmi", "HDMI", true),
      output("pipewire.speakers", "Speakers", false),
    ]);
    render(<NowPlaying entity={host.entity(TV)} />);
    expect(screen.getByText("1959 · on TV ▸ HDMI")).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Output" })).getByRole(
        "radio",
        { name: "Speakers" },
      ),
    );
    expect(host.sent).toEqual([
      {
        target: "pipewire.speakers",
        op: "media.audio_output.set_output",
        args: {},
      },
    ]);
  });

  it("says when nothing plays", () => {
    const host = recordingHost([
      entity(TV, "media.player", { state: "idle" }, { name: "TV" }),
    ]);
    render(<NowPlaying entity={host.entity(TV)} />);
    expect(screen.getByText("Nothing playing")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("useMediaHome and useMediaDetail", () => {
  const sections = [
    {
      id: "continue",
      title: "Continue watching",
      items: [item("item:a", "Film")],
    },
  ];

  it("asks for a library's home once, and again on reload, keeping the shelves meanwhile", async () => {
    const host = fakeHost([entity(LIB, "media.library")]);
    const { result } = renderHook(() => useMediaHome(LIB));
    expect(result.current.loading).toBe(true);
    expect(host.calls.map((c) => [c.target, c.op, c.args])).toEqual([
      [LIB, "media.library.home", {}],
    ]);
    await act(async () => host.calls[0]!.resolve(sections));
    expect(result.current.data).toEqual(sections);
    act(() => result.current.reload());
    expect(host.calls).toHaveLength(2);
    await act(async () => host.calls[1]!.reject("offline"));
    expect(result.current).toMatchObject({
      data: sections,
      error: "offline",
      loading: false,
    });
  });

  it("asks for an item's detail only once there is an item", async () => {
    const host = fakeHost([entity(LIB, "media.library")]);
    const { result, rerender } = renderHook(
      ({ id }: { id: string | null }) => useMediaDetail(LIB, id),
      {
        initialProps: { id: null as string | null },
      },
    );
    expect(result.current.loading).toBe(false);
    expect(host.calls).toHaveLength(0);
    rerender({ id: `${LIB}:item:a` });
    await waitFor(() => expect(host.calls).toHaveLength(1));
    expect(host.calls.map((c) => [c.target, c.op, c.args])).toEqual([
      [LIB, "media.library.detail", { item: `${LIB}:item:a` }],
    ]);
  });

  it("asks a plugin's own query once per set of arguments", async () => {
    const host = fakeHost([entity(PLAYER, "media.player")]);
    const { result, rerender } = renderHook(
      ({ n }: { n: number }) =>
        useHubQuery<MediaPage>(PLAYER, "spotify.player.queue", { n }),
      {
        initialProps: { n: 1 },
      },
    );
    rerender({ n: 1 });
    expect(host.calls.map((c) => [c.target, c.op, c.args])).toEqual([
      [PLAYER, "spotify.player.queue", { n: 1 }],
    ]);
    await act(async () => host.calls[0]!.resolve({ items: [] }));
    expect(result.current.data).toEqual({ items: [] });
    expectTypeOf(result.current.data).toEqualTypeOf<MediaPage | null>();
    const home = renderHook(() => useHubQuery(LIB, "media.library.home", {}));
    expectTypeOf(home.result.current.data).toEqualTypeOf<
      MediaSection[] | null
    >();
    expectTypeOf(() =>
      // @ts-expect-error a media operation takes the arguments MediaOperations gives it
      useHubQuery(LIB, "media.library.detail", { nope: 1 }),
    ).toBeFunction();
  });
});
