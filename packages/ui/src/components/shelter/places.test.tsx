import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PageRouteContext, type PageRoute } from "../../host";
import { fakeHost } from "../../testing";
import { Breadcrumbs } from "./Breadcrumbs";
import { Page, PageHeader, Section } from "./Page";
import { ResponsiveDialog } from "./ResponsiveDialog";

function route(back = vi.fn()): PageRoute {
  return {
    path: [],
    href: (to) => `#/page/x/${to.join("/")}`,
    navigate: vi.fn(),
    replace: vi.fn(),
    back,
  };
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
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => [
          a.textContent,
          a.getAttribute("href"),
          a.getAttribute("aria-current"),
        ]),
    ).toEqual([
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
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Shows", "Episode 1"]);
    fireEvent.keyDown(
      within(nav).getByRole("button", { name: "Places between" }),
      { key: "Enter" },
    );
    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["Twin Peaks", "#/page/x/item/tp"],
      ["Season 2", "#/page/x/item/tp/season/2"],
    ]);
  });

  it("puts a sub-view's breadcrumbs above its title and Back before it", () => {
    fakeHost();
    const back = vi.fn();
    render(
      <PageRouteContext.Provider value={route(back)}>
        <PageHeader
          title="Season 2"
          crumbs={crumbs.slice(0, 3)}
          back={["item", "tp"]}
        />
      </PageRouteContext.Provider>,
    );
    // An h2: the shell's header holds the view's h1.
    const heading = screen.getByRole("heading", { name: "Season 2", level: 2 });
    expect(
      screen
        .getByRole("navigation", { name: "Where you are" })
        .compareDocumentPosition(heading),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(back).toHaveBeenCalledWith(["item", "tp"]);
  });
});

describe("headings", () => {
  it("head a page's sections under the shell's h1, or under its PageHeader's title", () => {
    fakeHost();
    const { rerender } = render(
      <Page width="content">
        <Section title="Usage">
          <Section title="Nodes" />
        </Section>
      </Page>,
    );
    expect(screen.getByRole("heading", { name: "Usage" }).tagName).toBe("H2");
    expect(screen.getByRole("heading", { name: "Nodes" }).tagName).toBe("H3");

    rerender(
      <Page width="content">
        <PageHeader title="Morning" />
        <Section title="Usage">
          <Section title="Nodes" />
        </Section>
      </Page>,
    );
    expect(screen.getByRole("heading", { name: "Morning" }).tagName).toBe("H2");
    expect(screen.getByRole("heading", { name: "Usage" }).tagName).toBe("H3");
    expect(screen.getByRole("heading", { name: "Nodes" }).tagName).toBe("H4");
    expect(screen.queryAllByRole("heading", { level: 1 })).toEqual([]);
  });

  it("head a dialog's sections under its title", () => {
    fakeHost();
    render(
      <ResponsiveDialog open onOpenChange={() => {}} title="Desk lamp">
        <Section title="Colour" />
      </ResponsiveDialog>,
    );
    expect(screen.getByRole("heading", { name: "Desk lamp" }).tagName).toBe(
      "H2",
    );
    expect(screen.getByRole("heading", { name: "Colour" }).tagName).toBe("H3");
  });
});
