import { PageRouteContext, type PageRoute } from "@shelter/sdk";
import { fakeHost } from "@shelter/sdk/testing";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "../types.gen";
import { MediaSearch } from "./MediaSearch";
import { MediaToolbar } from "./MediaToolbar";
import { SearchHits } from "./SearchHit";

const LIB = "jellyfin.library";
const film = (n: string, title: string): MediaItem => ({
  id: `${LIB}:item:${n}`,
  source: LIB,
  kind: "movie",
  title,
  subtitle: "1972",
});
const FILMS = [
  film("1", "Aguirre, the Wrath of God"),
  film("2", "Fitzcarraldo"),
  film("3", "Stalker"),
];
const route: PageRoute = {
  path: [],
  href: (to) => `#/page/jellyfin.library/${to.join("/")}`,
  navigate: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
};
const KEY = "shelter.search:#/page/jellyfin.library/";

function setup() {
  fakeHost();
  const asked: string[] = [];
  const onSelect = vi.fn();
  const onSubmit = vi.fn();
  function Hits({ text }: { text: string }) {
    asked.push(text);
    return (
      <SearchHits
        items={FILMS.filter((f) => f.title.toLowerCase().includes(text))}
        loading={false}
        onSelect={onSelect}
      />
    );
  }
  render(
    <PageRouteContext.Provider value={route}>
      <MediaToolbar
        sections={[]}
        search={
          <MediaSearch label="Search films" hits={Hits} onSubmit={onSubmit} />
        }
      />
      <input aria-label="Other" />
      <p>Elsewhere</p>
    </PageRouteContext.Provider>,
  );
  const field = () => screen.getByRole("combobox", { name: "Search films" });
  return { asked, onSelect, onSubmit, field };
}

const type = (field: HTMLElement, text: string) =>
  fireEvent.change(field, { target: { value: text } });
const settle = () => act(() => vi.advanceTimersByTime(250));
const hits = () =>
  screen
    .queryAllByRole("option")
    .map((o) => within(o).queryAllByText(/./)[0]?.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches: query === "(min-width: 768px)",
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("MediaSearch", () => {
  it("shows the plugin's hits a moment after the last key, from two characters", () => {
    const { asked, field } = setup();
    fireEvent.focus(field());
    type(field(), "a");
    settle();
    expect(screen.queryByRole("option")).toBeNull();
    type(field(), "ag");
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByRole("option")).toBeNull();
    act(() => vi.advanceTimersByTime(50));
    expect(hits()).toEqual(["Aguirre, the Wrath of God"]);
    expect(screen.getByRole("option").textContent).toContain("Film");
    expect(asked.every((text) => text.length >= 2)).toBe(true);
  });

  it("sends the text on Enter, and a hit chosen with the arrow keys on Enter", () => {
    const { field, onSelect, onSubmit } = setup();
    fireEvent.focus(field());
    type(field(), "r");
    type(field(), "rr");
    settle();
    expect(hits()).toEqual(["Aguirre, the Wrath of God", "Fitzcarraldo"]);
    expect(
      screen
        .getAllByRole("option")
        .some((o) => o.getAttribute("aria-selected") === "true"),
    ).toBe(false);
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledWith("rr");

    fireEvent.focus(field());
    type(field(), "r");
    type(field(), "rr");
    settle();
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    fireEvent.keyDown(field(), { key: "ArrowUp" });
    expect(field().getAttribute("aria-activedescendant")).toBe(
      screen.getAllByRole("option")[0]!.id,
    );
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith(FILMS[0]);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("leaves Home and End to the field while no row is chosen", () => {
    const { field } = setup();
    fireEvent.focus(field());
    type(field(), "rr");
    settle();
    expect(fireEvent.keyDown(field(), { key: "End" })).toBe(true); // not prevented: the caret moves
    expect(
      screen
        .getAllByRole("option")
        .some((o) => o.getAttribute("aria-selected") === "true"),
    ).toBe(false);
  });

  it("sends the text from See all results", () => {
    const { field, onSubmit } = setup();
    fireEvent.focus(field());
    type(field(), " stalker ");
    settle();
    fireEvent.click(
      screen.getByRole("button", { name: "See all results for “stalker”" }),
    );
    expect(onSubmit).toHaveBeenCalledWith("stalker");
  });

  it("takes the focus on / from anywhere but another field", () => {
    const { field } = setup();
    const other = screen.getByRole("textbox", { name: "Other" });
    other.focus();
    fireEvent.keyDown(other, { key: "/" });
    expect(document.activeElement).toBe(other);
    fireEvent.keyDown(screen.getByText("Elsewhere"), { key: "/" });
    expect(document.activeElement).toBe(field());
  });

  it("keeps the last searches on this page and device, and removes one", () => {
    const { field, onSubmit } = setup();
    for (const text of ["stalker", "mirror", "Stalker"]) {
      type(field(), text);
      fireEvent.keyDown(field(), { key: "Enter" });
    }
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([
      "Stalker",
      "mirror",
    ]);
    type(field(), "");
    fireEvent.focus(field());
    expect(hits()).toEqual(["Stalker", "mirror"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove “mirror”" }));
    expect(hits()).toEqual(["Stalker"]);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(["Stalker"]);
    fireEvent.click(screen.getByRole("option", { name: /Stalker/ }));
    expect(onSubmit).toHaveBeenLastCalledWith("Stalker");
  });

  it("works with storage refused", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const { field, onSubmit } = setup();
    type(field(), "stalker");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledWith("stalker");
    type(field(), "");
    fireEvent.focus(field());
    expect(hits()).toEqual(["stalker"]);
  });
});
