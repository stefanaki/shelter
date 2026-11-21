import { pause, resume, setFocus } from "@noriginmedia/norigin-spatial-navigation";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { MediaItem } from "../../api.gen";
import { SurfaceContext } from "../../host";
import { useMediaBrowse, useMediaSearch } from "../../media/queries";
import { entity, fakeHost } from "../../testing";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs";
import { MediaHero } from "./MediaHero";
import { SearchField } from "./SearchField";

// The field pauses spatial navigation while typed in; the spies say when.
vi.mock("@noriginmedia/norigin-spatial-navigation", async (original) => ({
  ...(await original<typeof import("@noriginmedia/norigin-spatial-navigation")>()),
  pause: vi.fn(),
  resume: vi.fn(),
}));

const LIB = "jellyfin.library";
const film = (n: string, extra: Partial<MediaItem> = {}): MediaItem => ({ id: `${LIB}:item:${n}`, source: LIB, kind: "movie", title: `Film ${n}`, ...extra });

describe("MediaHero", () => {
  it("draws the backdrop and how far it was watched; with onSelect it is a button", () => {
    fakeHost();
    const item = film("a", { subtitle: "1959", backdrop: "a/Backdrop/0", resume: 30, duration: 120 });
    const onSelect = vi.fn();
    const { container, rerender } = render(<MediaHero item={item} />);
    expect(screen.getByRole("heading", { name: "Film a" })).toBeTruthy();
    expect(container.querySelector("img")?.getAttribute("src")).toBe(`/api/media/${LIB}/image/a/Backdrop/0?w=1280`);
    expect(screen.getByRole("progressbar", { name: "Progress" })).toBeTruthy();

    rerender(<MediaHero item={item} onSelect={onSelect} />);
    expect(screen.queryByRole("heading")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Film a/ }));
    expect(onSelect).toHaveBeenCalledWith(item);
  });
});

describe("SearchField", () => {
  it("reports the trimmed text when sent, and nothing for blanks", () => {
    fakeHost();
    const onSearch = vi.fn();
    render(<SearchField label="Search" defaultValue="old" onSearch={onSearch} />);
    const field = screen.getByRole("searchbox", { name: "Search" });
    expect((field as HTMLInputElement).value).toBe("old");
    fireEvent.change(field, { target: { value: "  " } });
    fireEvent.submit(field);
    fireEvent.change(field, { target: { value: " blows " } });
    fireEvent.submit(field);
    expect(onSearch.mock.calls).toEqual([["blows"]]);
  });

  it("takes a placeholder of its own and a length limit", () => {
    fakeHost();
    render(<SearchField label="Search Spotify" placeholder="Songs, albums…" maxLength={200} onSearch={() => undefined} />);
    const field = screen.getByRole("searchbox", { name: "Search Spotify" });
    expect(field.getAttribute("placeholder")).toBe("Songs, albums…");
    expect(field.getAttribute("maxlength")).toBe("200");
  });

  it("Enter sends it, on the TV too (its keyboard's OK)", () => {
    fakeHost();
    const onSearch = vi.fn();
    render(
      <SurfaceContext.Provider value="tv">
        <SearchField label="Search" onSearch={onSearch} />
      </SurfaceContext.Provider>,
    );
    const field = screen.getByRole("searchbox", { name: "Search" });
    fireEvent.change(field, { target: { value: "aguirre" } });
    const outside = vi.fn();
    window.addEventListener("keydown", outside);
    fireEvent.keyDown(field, { key: "Enter", keyCode: 13 });
    window.removeEventListener("keydown", outside);
    expect(onSearch).toHaveBeenCalledWith("aguirre");
    expect(outside).not.toHaveBeenCalled(); // spatial navigation never sees that OK
  });

  it("on the TV, typing pauses the remote, and the field gives it back even when removed", () => {
    fakeHost();
    vi.mocked(pause).mockClear();
    vi.mocked(resume).mockClear();
    const { unmount } = render(
      <SurfaceContext.Provider value="tv">
        <SearchField label="Search" onSearch={() => undefined} />
      </SurfaceContext.Provider>,
    );
    fireEvent.focus(screen.getByRole("searchbox", { name: "Search" }));
    expect(pause).toHaveBeenCalledOnce();
    unmount();
    expect(resume).toHaveBeenCalledOnce();
  });
});

describe("Tabs", () => {
  it("lets the TV remote choose a tab, and leaves the arrows to the remote", async () => {
    function Seasons() {
      const [value, setValue] = useState("one");
      return (
        <Tabs value={value} onValueChange={setValue}>
          <TabsList>
            <TabsTrigger value="one">Season 1</TabsTrigger>
            <TabsTrigger value="two" focusKey="two">
              Season 2
            </TabsTrigger>
          </TabsList>
        </Tabs>
      );
    }
    render(<Seasons />);
    const two = screen.getByRole("tab", { name: "Season 2" });
    await act(() => setFocus("two"));
    await waitFor(() => expect(two.dataset.focused).toBe("true"));
    fireEvent.keyDown(window, { keyCode: 13 });
    await waitFor(() => expect(two.getAttribute("aria-selected")).toBe("true"));
    // Radix focuses a pressed tab; its own arrow keys would then switch tabs under the remote.
    expect(document.activeElement).not.toBe(two);
  });
});

describe("useMediaBrowse and useMediaSearch", () => {
  it("browses a page at a time, More adding the next page under the first page's title", async () => {
    const host = fakeHost([entity(LIB, "media_source")]);
    const { result } = renderHook(() => useMediaBrowse(LIB, `${LIB}:view:1`));
    expect(result.current.loading).toBe(true);
    await act(async () => host.calls[0]!.resolve({ source: LIB, title: "Films", items: [film("a")], next: "60" }));
    expect(result.current).toMatchObject({ title: "Films", loading: false });
    act(() => result.current.more!());
    expect(host.calls[1]!.args).toEqual({ source: LIB, node: `${LIB}:view:1`, cursor: "60" });
    await act(async () => host.calls[1]!.resolve({ source: LIB, items: [film("b")] }));
    expect(result.current.items.map((i) => i.title)).toEqual(["Film a", "Film b"]);
    expect(result.current).toMatchObject({ title: "Films", more: null });
  });

  it("asks for a sort and the unwatched filter, and starts over when they change", async () => {
    const host = fakeHost([entity(LIB, "media_source")]);
    const node = `${LIB}:view:1`;
    const { result, rerender } = renderHook(({ unwatched }: { unwatched: boolean }) => useMediaBrowse(LIB, node, { sort: "added", unwatched }), {
      initialProps: { unwatched: false },
    });
    expect(host.calls[0]!.args).toEqual({ source: LIB, node, sort: "added" });
    await act(async () => host.calls[0]!.resolve({ source: LIB, items: [film("a")], next: "60" }));
    act(() => result.current.more!());
    expect(host.calls[1]!.args).toEqual({ source: LIB, node, sort: "added", cursor: "60" });
    rerender({ unwatched: true });
    await waitFor(() => expect(host.calls).toHaveLength(3));
    expect(host.calls[2]!.args).toEqual({ source: LIB, node, sort: "added", unwatched: true });
    expect(result.current.items).toEqual([]);
  });

  it("searches only once there is text, shows a failure, and Retry asks again", async () => {
    const host = fakeHost([entity(LIB, "media_source")]);
    const { result, rerender } = renderHook(({ q }: { q: string | null }) => useMediaSearch(LIB, q), { initialProps: { q: null as string | null } });
    expect(result.current.loading).toBe(false);
    expect(host.calls).toHaveLength(0);
    rerender({ q: "blows" });
    await waitFor(() => expect(host.calls).toHaveLength(1));
    expect(host.calls[0]!.args).toEqual({ source: LIB, query: "blows" });
    await act(async () => host.calls[0]!.reject("offline"));
    expect(result.current).toMatchObject({ items: [], error: "offline", loading: false });

    act(() => result.current.reload());
    expect(result.current).toMatchObject({ error: null, loading: true });
    expect(host.calls[1]!.args).toEqual({ source: LIB, query: "blows" });
    await act(async () => host.calls[1]!.resolve({ source: LIB, items: [film("a")] }));
    expect(result.current).toMatchObject({ error: null, loading: false });
  });

  it("reloads from the first page, keeping the items shown until it comes; after a failed page, that page", async () => {
    const host = fakeHost([entity(LIB, "media_source")]);
    const { result } = renderHook(() => useMediaBrowse(LIB, `${LIB}:view:1`));
    await act(async () => host.calls[0]!.resolve({ source: LIB, items: [film("a")], next: "60" }));
    act(() => result.current.more!());
    await act(async () => host.calls[1]!.resolve({ source: LIB, items: [film("b")] }));

    act(() => result.current.reload());
    expect(host.calls[2]!.args).toEqual({ source: LIB, node: `${LIB}:view:1` });
    expect(result.current.items).toHaveLength(2);
    await act(async () => host.calls[2]!.resolve({ source: LIB, items: [film("c")], next: "60" }));
    expect(result.current.items.map((i) => i.title)).toEqual(["Film c"]);

    act(() => result.current.more!());
    await act(async () => host.calls[3]!.reject("offline"));
    act(() => result.current.reload());
    expect(host.calls[4]!.args).toEqual({ source: LIB, node: `${LIB}:view:1`, cursor: "60" });
    await act(async () => host.calls[4]!.resolve({ source: LIB, items: [film("d")] }));
    expect(result.current.items.map((i) => i.title)).toEqual(["Film c", "Film d"]);
  });
});
