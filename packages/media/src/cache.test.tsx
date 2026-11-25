import { usePageRoute } from "@shelter/sdk";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LIST_CACHE_MS, LIST_CACHE_SIZE, ListCache } from "./cache";
import { useMediaBrowse } from "./queries";
import { MediaRoute } from "./testing";
import type { MediaItem } from "./types.gen";

const LIB = "jellyfin.library";
const NODE = `${LIB}:view:1`;
const film = (n: string): MediaItem => ({
  id: `${LIB}:item:${n}`,
  source: LIB,
  kind: "movie",
  title: `Film ${n}`,
});

describe("the list cache", () => {
  /** A library's grid, or an item's detail in its place. */
  function Library() {
    const { path, navigate, back } = usePageRoute();
    if (path[0] === "item")
      return <button onClick={() => back([])}>Back</button>;
    return <Grid onOpen={(i) => navigate(["item", i.id])} />;
  }

  function Grid({ onOpen }: { onOpen(item: MediaItem): void }) {
    const list = useMediaBrowse(LIB, NODE);
    return (
      <>
        {list.items.map((i) => (
          <button key={i.id} onClick={() => onOpen(i)}>
            {i.title}
          </button>
        ))}
        {list.more && <button onClick={list.more}>More</button>}
        <button onClick={list.reload}>Reload</button>
      </>
    );
  }

  it("shows a list after a detail at once, at the length it had, with no new call", async () => {
    const host = fakeHost([entity(LIB, "media.library")]);
    render(
      <MediaRoute>
        <Library />
      </MediaRoute>,
    );
    await act(async () =>
      host.calls[0]!.resolve({
        source: LIB,
        items: [film("a")],
        next: "60",
        total: 2,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    await act(async () =>
      host.calls[1]!.resolve({ source: LIB, items: [film("b")] }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Film b" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.getAllByRole("button", { name: /Film/ }).map((b) => b.textContent),
    ).toEqual(["Film a", "Film b"]);
    expect(host.calls).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(host.calls[2]!.args).toEqual({ node: NODE });
  });

  it("keeps the last lists used, each for five minutes", () => {
    let now = 0;
    const cache = new ListCache(() => now);
    const list = { items: [film("a")], title: null, total: null, next: null };
    for (let i = 0; i <= LIST_CACHE_SIZE; i++) cache.set(`list ${i}`, list);
    expect(cache.get("list 0")).toBeNull();
    expect(cache.get("list 1")).toEqual(list);
    cache.set("new", list); // "list 1" was used last, so "list 2" goes
    expect(cache.get("list 2")).toBeNull();
    expect(cache.get("list 1")).toEqual(list);
    now = LIST_CACHE_MS + 1;
    expect(cache.get("list 1")).toBeNull();
    cache.set("again", list);
    cache.drop("again");
    expect(cache.get("again")).toBeNull();
  });
});
