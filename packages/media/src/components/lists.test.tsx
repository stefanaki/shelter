import { entity, fakeHost } from "@shelter/sdk/testing";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "../types.gen";
import { MediaGrid, MediaRow } from "./MediaTiles";
import { PlayerPicker } from "./PlayerPicker";
import { TrackList } from "./TrackList";

const LIB = "jellyfin.library";
const film = (n: number): MediaItem => ({
  id: `${LIB}:item:${n}`,
  source: LIB,
  kind: "movie",
  title: `Film ${n}`,
});
const FILMS = Array.from({ length: 5 }, (_, i) => film(i + 1));
const track = (n: number): MediaItem => ({
  ...film(n),
  kind: "track",
  title: `Track ${n}`,
  duration: 200,
});

/** IntersectionObserver as the browser runs it, with the list's end brought into view by hand. */
class Watch {
  static all: Watch[] = [];
  constructor(
    readonly report: (entries: { isIntersecting: boolean }[]) => void,
    readonly options: IntersectionObserverInit,
  ) {
    Watch.all.push(this);
  }
  watching = false;
  observe() {
    this.watching = true;
  }
  disconnect() {
    this.watching = false;
  }
  static near(seen = true) {
    for (const w of Watch.all.filter((x) => x.watching))
      act(() => w.report([{ isIntersecting: seen }]));
  }
}

function wide(fine = true) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches:
          query === "(min-width: 768px)" ||
          (fine && query === "(min-width: 768px) and (pointer: fine)"),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
}

beforeEach(() => {
  Watch.all = [];
  vi.stubGlobal("IntersectionObserver", Watch);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a paged list", () => {
  it("asks for the next page as its end comes within a screen, and by Load more", () => {
    fakeHost();
    const more = vi.fn();
    const { rerender } = render(
      <MediaGrid
        items={FILMS}
        onSelect={() => undefined}
        more={more}
        total={1432}
      />,
    );
    expect(Watch.all.at(-1)!.options.rootMargin).toBe("0px 0px 100% 0px");
    Watch.near(false);
    expect(more).not.toHaveBeenCalled();
    Watch.near();
    expect(more).toHaveBeenCalledTimes(1);

    rerender(
      <MediaGrid
        items={FILMS}
        onSelect={() => undefined}
        more={more}
        total={1432}
        loading
      />,
    );
    Watch.near();
    expect(more).toHaveBeenCalledTimes(1);
    rerender(
      <MediaGrid
        items={FILMS}
        onSelect={() => undefined}
        more={more}
        total={1432}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(more).toHaveBeenCalledTimes(2);
  });

  it("counts what it shows, of the whole list when the source knows it", () => {
    fakeHost();
    const many = Array.from({ length: 1200 }, (_, i) => track(i));
    const { rerender } = render(
      <TrackList items={many} onPlay={() => undefined} total={1432} />,
    );
    expect(screen.getByText("1,200 of 1,432")).toBeTruthy();
    rerender(<TrackList items={many} onPlay={() => undefined} total={null} />);
    expect(screen.getByText("1,200")).toBeTruthy();
    rerender(<TrackList items={many} onPlay={() => undefined} />);
    expect(screen.queryByText("1,200")).toBeNull();
  });

  it("asks again for another list of the same length as its end comes into view", () => {
    fakeHost();
    const more = vi.fn();
    const { rerender } = render(
      <MediaGrid
        items={FILMS}
        onSelect={() => undefined}
        more={more}
        total={null}
      />,
    );
    Watch.near();
    rerender(
      <MediaGrid
        items={[]}
        onSelect={() => undefined}
        more={null}
        loading
        total={null}
      />,
    );
    rerender(
      <MediaGrid
        items={FILMS.map((f) => ({ ...f, id: `${f.id}b` }))}
        onSelect={() => undefined}
        more={more}
        total={null}
      />,
    );
    Watch.near();
    expect(more).toHaveBeenCalledTimes(2);
  });

  it("draws skeletons while a page loads: the grid's last row and one more, the list's rows", () => {
    fakeHost();
    const { container, rerender } = render(
      <MediaGrid
        items={FILMS}
        onSelect={() => undefined}
        loading
        total={null}
      />,
    );
    // jsdom lays out no columns: one column, so one row more.
    expect(
      container.querySelectorAll("[aria-busy='true'] > [aria-hidden='true']"),
    ).toHaveLength(1);
    rerender(
      <MediaGrid items={[]} onSelect={() => undefined} loading total={null} />,
    );
    expect(
      container.querySelectorAll("[aria-busy='true'] > [aria-hidden='true']"),
    ).toHaveLength(3);
    rerender(<TrackList items={[track(1)]} onPlay={() => undefined} loading />);
    expect(container.querySelectorAll("tr[data-skeleton]")).toHaveLength(2);
  });
});

describe("MediaRow's buttons", () => {
  function shelf() {
    const view = document.querySelector<HTMLElement>(
      "[data-media-row] [data-radix-scroll-area-viewport]",
    )!;
    Object.defineProperty(view, "clientWidth", {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(view, "scrollWidth", {
      configurable: true,
      value: 1000,
    });
    view.scrollBy = vi.fn() as typeof view.scrollBy;
    return view;
  }
  const scrolled = (view: HTMLElement, to: number) => {
    view.scrollLeft = to;
    fireEvent.scroll(view);
  };

  it("scroll the shelf by its width while it holds more than it shows, and turn off at its ends", () => {
    fakeHost();
    wide();
    const { rerender } = render(
      <MediaRow title="Films" items={FILMS} onSelect={() => undefined} />,
    );
    expect(screen.queryByRole("button", { name: "Scroll on" })).toBeNull(); // it shows all it holds
    const view = shelf();
    scrolled(view, 0);
    const back = screen.getByRole("button", { name: "Scroll back" });
    const on = screen.getByRole("button", { name: "Scroll on" });
    expect([
      back.hasAttribute("disabled"),
      on.hasAttribute("disabled"),
    ]).toEqual([true, false]);
    fireEvent.click(on);
    expect(view.scrollBy).toHaveBeenCalledWith(
      expect.objectContaining({ left: 400 }),
    );
    scrolled(view, 300);
    expect([
      back.hasAttribute("disabled"),
      on.hasAttribute("disabled"),
    ]).toEqual([false, false]);
    scrolled(view, 600);
    expect([
      back.hasAttribute("disabled"),
      on.hasAttribute("disabled"),
    ]).toEqual([false, true]);
    rerender(
      <MediaRow
        title="Films"
        items={FILMS}
        onSelect={() => undefined}
        onMore={() => undefined}
      />,
    );
    expect(screen.getByRole("button", { name: "See all" })).toBeTruthy();
  });

  it("are left out for a finger", () => {
    fakeHost();
    wide(false);
    render(<MediaRow title="Films" items={FILMS} onSelect={() => undefined} />);
    expect(screen.queryByRole("button", { name: "Scroll on" })).toBeNull();
  });
});

describe("PlayerPicker", () => {
  it("names the chosen player and its state, and lists each with what plays and the plugin's row action", () => {
    const living = entity(
      "spotify.living",
      "media.player",
      {
        state: "playing",
        item: { ...track(1), title: "So What", subtitle: "Miles Davis" },
      },
      { name: "Living room" },
    );
    const desk = entity(
      "spotify.desk",
      "media.player",
      { state: "idle" },
      { name: "Desk" },
    );
    fakeHost([living, desk]);
    wide();
    const playHere = vi.fn();
    render(
      <PlayerPicker
        players={[living, desk]}
        player={living.id}
        onSelect={() => undefined}
        rowAction={(p) =>
          p.id === desk.id ? (
            <button onClick={() => playHere(p.id)}>Play here</button>
          ) : null
        }
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Living room · playing" }),
    );
    const rows = screen.getAllByRole("radio");
    expect(
      rows.map((r) => [
        r.getAttribute("aria-label"),
        r.getAttribute("aria-checked"),
      ]),
    ).toEqual([
      ["Living room", "true"],
      ["Desk", "false"],
    ]);
    expect(
      within(rows[0]!).getByText("Playing · So What · Miles Davis"),
    ).toBeTruthy();
    expect(within(rows[1]!).getByText("Ready")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Play here" })).toHaveLength(
      1,
    );
    fireEvent.click(screen.getByRole("button", { name: "Play here" }));
    expect(playHere).toHaveBeenCalledWith(desk.id);
  });
});
