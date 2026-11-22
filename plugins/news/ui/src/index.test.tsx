import { PageRouteContext, type EntityOut, type PageOut } from "@shelter/sdk";
import { entity, fakeHost } from "@shelter/sdk/testing";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import NewsUi from "./index";
import type { Article } from "./types.gen";

const NOW = Date.now() / 1000;

function article(n: number, source: string, hoursAgo: number, image: string | null = `https://img.test/${source}/${n}.jpg`): Article {
  return {
    id: `${source}-${n}`,
    title: `${source} headline ${n}`,
    link: `https://${source.toLowerCase()}.test/${n}`,
    source,
    published: NOW - hoursAgo * 3600,
    summary: `What happened in ${source} story ${n}.`,
    image,
  };
}

const WORLD = Array.from({ length: 12 }, (_, i) => article(i + 1, "BBC", i * 2 + 1));
const LOCAL = [article(1, "ERT", 0.5), article(2, "ERT", 4), article(3, "ERT", 30, null)];

const feed = (id: string, name: string, items: Article[]): EntityOut =>
  entity(id, "news.feed", { items, count: items.length }, { name, guests: true });

const PAGE: PageOut = {
  id: "news.news",
  connection: "news",
  title: { en: "News", el: "Ειδήσεις" },
  icon: "newspaper",
  entities: ["news.world", "news.local"],
  queries: [],
};

function card(id: string, w: number, h: number) {
  const Card = NewsUi.card;
  const e = [feed("news.world", "World", WORLD), feed("news.local", "Local", LOCAL)].find((f) => f.id === id)!;
  return render(<Card entity={e} size={{ w, h }} />);
}

/** The News page with a working page route. */
function Page() {
  const [path, setPath] = useState<string[]>([]);
  return (
    <PageRouteContext.Provider value={{ path, href: () => "#", navigate: setPath }}>
      {NewsUi.page({ page: "news.news" })}
    </PageRouteContext.Provider>
  );
}

const titles = (root: HTMLElement) => within(root).getAllByRole("link").map((a) => /(BBC|ERT) headline \d+/.exec(a.textContent ?? "")?.[0]);

test("a taller card lists more headlines, newest first", () => {
  fakeHost();
  const short = card("news.world", 4, 2).container;
  const shortRows = within(short).getAllByRole("link");
  const tall = card("news.world", 4, 6).container;
  const tallRows = within(tall).getAllByRole("link");

  expect(shortRows.length).toBeGreaterThan(0);
  expect(tallRows.length).toBeGreaterThan(shortRows.length);
  expect(titles(tall)[0]).toBe("BBC headline 1");
  expect(within(tall).getAllByText(/^BBC · /)[0]!.textContent).toBe("BBC · 1 h");
});

test("a card shows images only from four cells wide", () => {
  fakeHost();
  expect(card("news.world", 3, 4).container.querySelector("img")).toBeNull();
  expect(card("news.world", 4, 4).container.querySelector("img")).not.toBeNull();
});

test("links open in a new tab, telling the article nothing of the hub", () => {
  fakeHost();
  const { container } = card("news.world", 4, 4);
  for (const link of within(container).getAllByRole("link")) {
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  }
  const img = container.querySelector("img")!;
  expect(img.getAttribute("loading")).toBe("lazy");
  expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
});

test("an image that fails to load is not shown", () => {
  fakeHost();
  const { container } = card("news.local", 4, 4);
  const images = container.querySelectorAll("img");
  expect(images).toHaveLength(2); // the third article has none
  fireEvent.error(images[0]!);
  expect(container.querySelectorAll("img")).toHaveLength(1);
  expect(screen.getByText("ERT headline 1")).toBeTruthy(); // the row stays
});

test("the page has All and a tab per group; All merges them in date order", () => {
  fakeHost([feed("news.world", "World", WORLD.slice(0, 3)), feed("news.local", "Local", LOCAL)], { pages: [PAGE], role: "guest" });
  render(<Page />);

  const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
  expect(tabs).toEqual(["All", "World", "Local"]);
  expect(screen.getByRole("tab", { name: "All" }).getAttribute("aria-selected")).toBe("true");
  const list = screen.getByRole("list");
  expect(titles(list)).toEqual([
    "ERT headline 1", // 30 min
    "BBC headline 1", // 1 h
    "BBC headline 2", // 3 h
    "ERT headline 2", // 4 h
    "BBC headline 3", // 5 h
    "ERT headline 3", // 30 h
  ]);
  expect(screen.getByText("What happened in ERT story 1.")).toBeTruthy();

  fireEvent.mouseDown(screen.getByRole("tab", { name: "Local" }), { button: 0 });
  expect(screen.getByRole("tab", { name: "Local" }).getAttribute("aria-selected")).toBe("true");
  expect(titles(screen.getByRole("list"))).toEqual(["ERT headline 1", "ERT headline 2", "ERT headline 3"]);
});

test("All stays All beside a group named Undefined, and counts a tracked link once", () => {
  const tracked = { ...LOCAL[0]!, id: "other-guid", link: `${LOCAL[0]!.link}?utm_source=rss#top` };
  fakeHost([feed("news.undefined", "Undefined", [tracked]), feed("news.local", "Local", LOCAL)], {
    pages: [{ ...PAGE, entities: ["news.undefined", "news.local"] }],
  });
  render(<Page />);

  expect(screen.getByRole("tab", { name: "All" }).getAttribute("aria-selected")).toBe("true");
  expect(titles(screen.getByRole("list"))).toEqual(["ERT headline 1", "ERT headline 2", "ERT headline 3"]);
});

test("two articles that share a guid both show, each its own row", () => {
  fakeHost();
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  onTestFinished(() => errors.mockRestore());
  const twins = [article(1, "BBC", 1), { ...article(2, "BBC", 2), id: "BBC-1" }];
  const { container } = render(<NewsUi.card entity={feed("news.world", "World", twins)} size={{ w: 4, h: 4 }} />);
  expect(titles(container)).toEqual(["BBC headline 1", "BBC headline 2"]);
  expect(errors).not.toHaveBeenCalled(); // React's duplicate key warning
});

test("the detail lists every item; an empty group says so", () => {
  fakeHost([feed("news.world", "World", WORLD), feed("news.quiet", "Quiet", [])]);
  const Detail = NewsUi.detail;
  const world = render(<Detail entity={feed("news.world", "World", WORLD)} />).container;
  expect(within(world).getAllByRole("link")).toHaveLength(12);
  const quiet = render(<Detail entity={feed("news.quiet", "Quiet", [])} />).container;
  expect(quiet.textContent).toBe("No headlines yet");
});

test("labels are in Greek too", () => {
  fakeHost([feed("news.world", "World", WORLD.slice(0, 1))], { pages: [PAGE], locale: "el" });
  render(<Page />);
  expect(screen.getByRole("tab", { name: "Όλα" })).toBeTruthy();
  expect(screen.getByText(/BBC · 1 ώρ\./)).toBeTruthy();
});
