import { PageRouteContext, type PageRoute } from "@shelter/sdk";
import { fakeHost } from "@shelter/sdk/testing";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MediaToolbar, type ToolbarSection } from "./MediaToolbar";

function route(back = vi.fn()): PageRoute {
  return {
    path: [],
    href: (to) => `#/page/x/${to.join("/")}`,
    navigate: vi.fn(),
    replace: vi.fn(),
    back,
  };
}

describe("MediaToolbar", () => {
  const SECTIONS: ToolbarSection[] = [
    "Home",
    "Films",
    "Shows",
    "Concerts",
    "Kids",
  ].map((label) => ({
    id: label.toLowerCase(),
    label,
    path: label === "Home" ? [] : ["library", label.toLowerCase()],
  }));

  afterEach(() => vi.restoreAllMocks());

  it("links each section and marks the current one", () => {
    fakeHost();
    render(
      <PageRouteContext.Provider value={route()}>
        <MediaToolbar
          sections={SECTIONS}
          current="shows"
          end={<button>Living room</button>}
        />
      </PageRouteContext.Provider>,
    );
    const nav = screen.getByRole("navigation", { name: "Sections" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => [a.textContent, a.getAttribute("href")]),
    ).toHaveLength(5);
    expect(
      within(nav)
        .getByRole("link", { name: "Shows" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      within(nav).getByRole("link", { name: "Home" }).getAttribute("href"),
    ).toBe("#/page/x/");
    expect(screen.getByRole("button", { name: "Living room" })).toBeTruthy();
  });

  it("folds the sections that do not fit into a menu, which names the current one", async () => {
    fakeHost();
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.tagName === "NAV" ? 250 : 0;
      },
    );
    render(
      <PageRouteContext.Provider value={route()}>
        <MediaToolbar sections={SECTIONS} current="concerts" />
      </PageRouteContext.Provider>,
    );
    const nav = screen.getByRole("navigation", { name: "Sections" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Home"]);
    const menu = within(nav).getByRole("button", { name: "Concerts" });
    expect(menu.getAttribute("aria-current")).toBe("page");
    fireEvent.keyDown(menu, { key: "Enter" });
    const items = within(await screen.findByRole("menu")).getAllByRole(
      "menuitem",
    );
    expect(items.map((a) => a.textContent)).toEqual([
      "Films",
      "Shows",
      "Concerts",
      "Kids",
    ]);
    expect(items[2]!.getAttribute("aria-current")).toBe("page");
  });

  it("below md, opens the search across the bar from a button, and gives the bar back", async () => {
    fakeHost();
    render(
      <PageRouteContext.Provider value={route()}>
        <MediaToolbar
          sections={SECTIONS}
          search={<input aria-label="Find" />}
        />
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
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Search this page" }),
      ),
    );
  });

  it("from md, shows the search field in the bar", () => {
    fakeHost();
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query === "(min-width: 768px)",
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    render(
      <PageRouteContext.Provider value={route()}>
        <MediaToolbar
          sections={SECTIONS}
          search={<input aria-label="Find" />}
        />
      </PageRouteContext.Provider>,
    );
    expect(screen.getByRole("textbox", { name: "Find" })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Search this page" }),
    ).toBeNull();
  });
});
