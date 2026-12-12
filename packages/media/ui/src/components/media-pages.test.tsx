import { entity, fakeHost } from "@shelter/sdk/testing";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useMediaBrowse, useMediaSearch } from "../queries";
import { mediaClient } from "../testing";
import type { MediaItem } from "../types.gen";
import { MediaBackdrop, MediaHero } from "./MediaHero";

const LIB = "jellyfin.library";
const film = (n: string, extra: Partial<MediaItem> = {}): MediaItem => ({
  id: `${LIB}:item:${n}`,
  source: LIB,
  kind: "movie",
  title: `Film ${n}`,
  ...extra,
});

describe("MediaHero", () => {
  it("draws the backdrop, its title, the plugin's marks under the subtitle, then its actions", () => {
    fakeHost();
    const item = film("a", {
      subtitle: "1959",
      backdrop: "a/Backdrop/0",
      resume: 30,
      duration: 120,
    });
    const onPlay = vi.fn();
    const { container } = render(
      <MediaHero item={item} actions={<button onClick={onPlay}>Resume</button>}>
        <span>20 min left</span>
      </MediaHero>,
      { wrapper: mediaClient() },
    );
    const hero = screen.getByRole("region", { name: "Film a" });
    expect(within(hero).getByRole("heading", { name: "Film a" })).toBeTruthy();
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      `/c/media/image/${LIB}/a/Backdrop/0?w=1920`,
    );
    expect(screen.getByText("1959").nextElementSibling?.textContent).toBe(
      "20 min left",
    );
    fireEvent.click(within(hero).getByRole("button", { name: "Resume" }));
    expect(onPlay).toHaveBeenCalledOnce();
  });
});

describe("MediaBackdrop", () => {
  it("draws the item's wide art behind the head, and the head alone without it", () => {
    fakeHost();
    const { container, rerender } = render(
      <MediaBackdrop item={film("a", { backdrop: "a/Backdrop/0" })}>
        <h1>Film a</h1>
      </MediaBackdrop>,
      { wrapper: mediaClient() },
    );
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      `/c/media/image/${LIB}/a/Backdrop/0?w=1920`,
    );
    expect(screen.getByRole("heading", { name: "Film a" })).toBeTruthy();

    rerender(
      <MediaBackdrop item={film("b", { image: "b/Primary/0" })}>
        <h1>Film b</h1>
      </MediaBackdrop>,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("heading", { name: "Film b" })).toBeTruthy();
  });
});

describe("useMediaBrowse and useMediaSearch", () => {
  it("browses a page at a time, More adding the next page under the first page's title", async () => {
    const host = fakeHost([entity(LIB, "media.library")]);
    const { result } = renderHook(() => useMediaBrowse(LIB, `${LIB}:view:1`));
    expect(result.current.loading).toBe(true);
    expect(host.calls[0]).toMatchObject({
      target: LIB,
      op: "media.library.browse",
      args: { node: `${LIB}:view:1` },
    });
    await act(async () =>
      host.calls[0]!.resolve({
        source: LIB,
        title: "Films",
        items: [film("a")],
        next: "60",
      }),
    );
    expect(result.current).toMatchObject({ title: "Films", loading: false });
    act(() => result.current.more!());
    expect(host.calls[1]!.args).toEqual({
      node: `${LIB}:view:1`,
      cursor: "60",
    });
    await act(async () =>
      host.calls[1]!.resolve({ source: LIB, items: [film("b")] }),
    );
    expect(result.current.items.map((i) => i.title)).toEqual([
      "Film a",
      "Film b",
    ]);
    expect(result.current).toMatchObject({ title: "Films", more: null });
  });

  it("asks for a sort and the unwatched filter, and starts over when they change", async () => {
    const host = fakeHost([entity(LIB, "media.library")]);
    const node = `${LIB}:view:1`;
    const { result, rerender } = renderHook(
      ({ unwatched }: { unwatched: boolean }) =>
        useMediaBrowse(LIB, node, { sort: "added", unwatched }),
      {
        initialProps: { unwatched: false },
      },
    );
    expect(host.calls[0]!.args).toEqual({ node, sort: "added" });
    await act(async () =>
      host.calls[0]!.resolve({ source: LIB, items: [film("a")], next: "60" }),
    );
    act(() => result.current.more!());
    expect(host.calls[1]!.args).toEqual({ node, sort: "added", cursor: "60" });
    rerender({ unwatched: true });
    await waitFor(() => expect(host.calls).toHaveLength(3));
    expect(host.calls[2]!.args).toEqual({
      node,
      sort: "added",
      unwatched: true,
    });
    expect(result.current.items).toEqual([]);
  });

  it("asks for the sort the other way, and reads the whole list's total from the first page", async () => {
    const host = fakeHost([entity(LIB, "media.library")]);
    const node = `${LIB}:view:1`;
    const { result } = renderHook(() =>
      useMediaBrowse(LIB, node, { sort: "added", reverse: true }),
    );
    expect(host.calls[0]!.args).toEqual({ node, sort: "added", reverse: true });
    expect(result.current.total).toBeNull();
    await act(async () =>
      host.calls[0]!.resolve({
        source: LIB,
        items: [film("a")],
        next: "60",
        total: 61,
      }),
    );
    expect(result.current.total).toBe(61);
    act(() => result.current.more!());
    await act(async () =>
      host.calls[1]!.resolve({ source: LIB, items: [film("b")] }),
    );
    expect(result.current).toMatchObject({ total: 61, more: null });
  });

  it("searches by kinds, and has no total where the source gives none", async () => {
    const host = fakeHost([entity(LIB, "media.library")]);
    const { result, rerender } = renderHook(
      ({ kinds }: { kinds?: MediaItem["kind"][] }) =>
        useMediaSearch(LIB, "blows", kinds),
      {
        initialProps: {
          kinds: ["movie", "series"] as MediaItem["kind"][] | undefined,
        },
      },
    );
    expect(host.calls[0]).toMatchObject({
      target: LIB,
      op: "media.library.search",
      args: { query: "blows", kinds: ["movie", "series"] },
    });
    await act(async () =>
      host.calls[0]!.resolve({ source: LIB, items: [film("a")] }),
    );
    expect(result.current.total).toBeNull();
    rerender({ kinds: ["movie", "series"] });
    expect(host.calls).toHaveLength(1);
    rerender({ kinds: undefined });
    await waitFor(() => expect(host.calls).toHaveLength(2));
    expect(host.calls[1]!.args).toEqual({ query: "blows" });
  });

  it("searches only once there is text, shows a failure, and Retry asks again", async () => {
    const host = fakeHost([entity(LIB, "media.library")]);
    const { result, rerender } = renderHook(
      ({ q }: { q: string | null }) => useMediaSearch(LIB, q),
      { initialProps: { q: null as string | null } },
    );
    expect(result.current.loading).toBe(false);
    expect(host.calls).toHaveLength(0);
    rerender({ q: "blows" });
    await waitFor(() => expect(host.calls).toHaveLength(1));
    expect(host.calls[0]!.args).toEqual({ query: "blows" });
    await act(async () => host.calls[0]!.reject("offline"));
    expect(result.current).toMatchObject({
      items: [],
      error: "offline",
      loading: false,
    });

    act(() => result.current.reload());
    expect(result.current).toMatchObject({ error: null, loading: true });
    expect(host.calls[1]!.args).toEqual({ query: "blows" });
    await act(async () =>
      host.calls[1]!.resolve({ source: LIB, items: [film("a")] }),
    );
    expect(result.current).toMatchObject({ error: null, loading: false });
  });

  it("reloads from the first page, keeping the items shown until it comes; after a failed page, that page", async () => {
    const host = fakeHost([entity(LIB, "media.library")]);
    const { result } = renderHook(() => useMediaBrowse(LIB, `${LIB}:view:1`));
    await act(async () =>
      host.calls[0]!.resolve({ source: LIB, items: [film("a")], next: "60" }),
    );
    act(() => result.current.more!());
    await act(async () =>
      host.calls[1]!.resolve({ source: LIB, items: [film("b")] }),
    );

    act(() => result.current.reload());
    expect(host.calls[2]!.args).toEqual({ node: `${LIB}:view:1` });
    expect(result.current.items).toHaveLength(2);
    await act(async () =>
      host.calls[2]!.resolve({ source: LIB, items: [film("c")], next: "60" }),
    );
    expect(result.current.items.map((i) => i.title)).toEqual(["Film c"]);

    act(() => result.current.more!());
    await act(async () => host.calls[3]!.reject("offline"));
    expect(result.current.more).toBeNull(); // Retry, not the list's end in view, asks again
    act(() => result.current.reload());
    expect(host.calls[4]!.args).toEqual({
      node: `${LIB}:view:1`,
      cursor: "60",
    });
    await act(async () =>
      host.calls[4]!.resolve({ source: LIB, items: [film("d")] }),
    );
    expect(result.current.items.map((i) => i.title)).toEqual([
      "Film c",
      "Film d",
    ]);
  });
});
