import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PageRouteContext, type PageRoute } from "../../host";
import { fakeHost } from "../../testing";
import { Breadcrumbs } from "./Breadcrumbs";
import { MediaToolbar, type ToolbarSection } from "./MediaToolbar";
import { PageHeader } from "./Page";

function route(back = vi.fn()): PageRoute {
  return { path: [], href: (to) => `#/page/x/${to.join("/")}`, navigate: vi.fn(), replace: vi.fn(), back };
}

describe("Breadcrumbs and PageHeader", () => {
  const crumbs = [
    { label: "Shows", path: ["library", "shows"] },
    { label: "Twin Peaks", path: ["item", "tp"] },
    { label: "Season 2", path: ["item", "tp", "season", "2"] },
    { label: "Episode 1", path: ["item", "e1"] },
  ];

  it("links the places on the way, and names the last as the current one", () => {
    fakeHost();
    render(
      <PageRouteContext.Provider value={route()}>
        <Breadcrumbs crumbs={crumbs.slice(0, 3)} />
      </PageRouteContext.Provider>,
    );
    const nav = screen.getByRole("navigation", { name: "Where you are" });
    expect(within(nav).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
      ["Shows", "#/page/x/library/shows", null],
      ["Twin Peaks", "#/page/x/item/tp", null],
      ["Season 2", null, "page"],
    ]);
  });

  it("folds the middle places into a menu when there are more than three", async () => {
    fakeHost();
    render(
      <PageRouteContext.Provider value={route()}>
        <Breadcrumbs crumbs={crumbs} />
      </PageRouteContext.Provider>,
    );
    const nav = screen.getByRole("navigation", { name: "Where you are" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Shows", "Episode 1"]);
    fireEvent.keyDown(within(nav).getByRole("button", { name: "Places between" }), { key: "Enter" });
    const menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Twin Peaks", "#/page/x/item/tp"],
      ["Season 2", "#/page/x/item/tp/season/2"],
    ]);
  });

  it("puts a sub-view's breadcrumbs above its title and Back before it", () => {
    fakeHost();
    const back = vi.fn();
    render(
      <PageRouteContext.Provider value={route(back)}>
        <PageHeader title="Season 2" crumbs={crumbs.slice(0, 3)} back={["item", "tp"]} />
      </PageRouteContext.Provider>,
    );
    const heading = screen.getByRole("heading", { name: "Season 2" });
    expect(screen.getByRole("navigation", { name: "Where you are" }).compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(back).toHaveBeenCalledWith(["item", "tp"]);
  });
});

describe("MediaToolbar", () => {
  const SECTIONS: ToolbarSection[] = ["Home", "Films", "Shows", "Concerts", "Kids"].map((label) => ({
    id: label.toLowerCase(),
    label,
    path: label === "Home" ? [] : ["library", label.toLowerCase()],
  }));

  afterEach(() => vi.restoreAllMocks());

  it("links each section and marks the current one", () => {
    fakeHost();
    render(
      <PageRouteContext.Provider value={route()}>
        <MediaToolbar sections={SECTIONS} current="shows" end={<button>Living room</button>} />
      </PageRouteContext.Provider>,
    );
    const nav = screen.getByRole("navigation", { name: "Sections" });
    expect(within(nav).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toHaveLength(5);
    expect(within(nav).getByRole("link", { name: "Shows" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "Home" }).getAttribute("href")).toBe("#/page/x/");
    expect(screen.getByRole("button", { name: "Living room" })).toBeTruthy();
  });

  it("folds the sections that do not fit into a menu, which names the current one", async () => {
    fakeHost();
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.tagName === "NAV" ? 250 : 0;
    });
    render(
      <PageRouteContext.Provider value={route()}>
        <MediaToolbar sections={SECTIONS} current="concerts" />
      </PageRouteContext.Provider>,
    );
    const nav = screen.getByRole("navigation", { name: "Sections" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Home"]);
    const menu = within(nav).getByRole("button", { name: "Concerts" });
    expect(menu.getAttribute("aria-current")).toBe("page");
    fireEvent.keyDown(menu, { key: "Enter" });
    const items = within(await screen.findByRole("menu")).getAllByRole("menuitem");
    expect(items.map((a) => a.textContent)).toEqual(["Films", "Shows", "Concerts", "Kids"]);
    expect(items[2]!.getAttribute("aria-current")).toBe("page");
  });

  it("below md, opens the search across the bar from a button, and gives the bar back", async () => {
    fakeHost();
    render(
      <PageRouteContext.Provider value={route()}>
        <MediaToolbar sections={SECTIONS} search={<input aria-label="Find" />} />
      </PageRouteContext.Provider>,
    );
    expect(screen.queryByRole("textbox", { name: "Find" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Search this page" }));
    const field = screen.getByRole("textbox", { name: "Find" });
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.getByRole("navigation", { name: "Sections" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Find" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Search this page" })));
  });

  it("from md, shows the search field in the bar", () => {
    fakeHost();
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) => ({ matches: query === "(min-width: 768px)", media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList,
    );
    render(
      <PageRouteContext.Provider value={route()}>
        <MediaToolbar sections={SECTIONS} search={<input aria-label="Find" />} />
      </PageRouteContext.Provider>,
    );
    expect(screen.getByRole("textbox", { name: "Find" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Search this page" })).toBeNull();
  });
});
