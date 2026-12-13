import type { Entity } from "@shelter/sdk";
import {
  Card,
  Detail,
  entity,
  fakeHost,
  MemoryRoute,
} from "@shelter/sdk/testing";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import NewsUi from "./index";
import type { Article } from "./types.gen";

const FEED = NewsUi.entities["news.feed"];
const NEWS_PAGE = NewsUi.pages.find((p) => p.id === "news")!;

const NOW = Date.now() / 1000;

afterEach(() => localStorage.clear());

function seen(shownHoursAgo: Record<string, number>, read: string[] = []) {
  const shown = Object.fromEntries(
    Object.entries(shownHoursAgo).map(([id, h]) => [id, NOW - h * 3600]),
  );
  localStorage.setItem("shelter.news", JSON.stringify({ read, shown }));
}

function article(
  n: number,
  source: string,
  hoursAgo: number,
  image: string | null = `https://img.test/${source}/${n}.jpg`,
): Article {
  return {
    id: `${source}-${n}`,
    title: `${source} headline ${n}`,
    link: `https://${source.toLowerCase()}.test/${n}`,
    source,
    published: NOW - hoursAgo * 3600,
    summary: `What happened in ${source} story ${n}.`,
    image,
    first_seen: NOW - hoursAgo * 3600,
  };
}

const WORLD = Array.from({ length: 12 }, (_, i) =>
  article(i + 1, "BBC", i * 2 + 1),
);
const LOCAL = [
  article(1, "ERT", 0.5),
  article(2, "ERT", 4),
  article(3, "ERT", 30, null),
];

const feed = (id: string, name: string, items: Article[]): Entity =>
  entity(
    id,
    "news.feed",
    {
      items,
      count: items.length,
      latest_title: items[0]?.title ?? null,
      latest_at: items[0]?.published ?? null,
    },
    { name, guests: true },
  );

function card(id: string, w: number, h: number) {
  const e = [
    feed("news.world", "World", WORLD),
    feed("news.local", "Local", LOCAL),
  ].find((f) => f.id === id)!;
  return render(<FEED.card entity={e} size={{ w, h }} />);
}

function Page() {
  return (
    <MemoryRoute>
      <NEWS_PAGE.view connection="news" />
    </MemoryRoute>
  );
}

const titles = (root: HTMLElement) =>
  within(root)
    .getAllByRole("link")
    .map((a) => /(BBC|ERT) headline \d+/.exec(a.textContent ?? "")?.[0]);

test("a taller card lists more headlines, newest first", () => {
  fakeHost();
  const short = card("news.world", 4, 2).container;
  const shortRows = within(short).getAllByRole("link");
  const tall = card("news.world", 4, 6).container;
  const tallRows = within(tall).getAllByRole("link");

  expect(shortRows.length).toBeGreaterThan(0);
  expect(tallRows.length).toBeGreaterThan(shortRows.length);
  expect(titles(tall)[0]).toBe("BBC headline 1");
  expect(within(tall).getAllByText(/^BBC · /)[0]!.textContent).toBe(
    "BBC · 1 h",
  );
});

test("a card shows images only from four cells wide", () => {
  fakeHost();
  expect(card("news.world", 3, 4).container.querySelector("img")).toBeNull();
  expect(
    card("news.world", 4, 4).container.querySelector("img"),
  ).not.toBeNull();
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

test("a missing or failed picture leaves its source's initial in the slot", () => {
  fakeHost();
  const { container } = card("news.local", 4, 4);
  const images = container.querySelectorAll("img");
  expect(images).toHaveLength(2);
  expect(
    [...container.querySelectorAll("[data-tile]")].map((t) => t.textContent),
  ).toEqual(["E"]); // the third has none
  fireEvent.error(images[0]!);
  expect(container.querySelectorAll("img")).toHaveLength(1);
  expect(container.querySelectorAll("[data-tile]")).toHaveLength(2);
  expect(screen.getByText("ERT headline 1")).toBeTruthy(); // the row stays
});

test("an opened headline is dimmed, here and in every view of it", () => {
  fakeHost();
  const first = card("news.world", 4, 4).container;
  const second = card("news.world", 4, 4).container;
  const link = within(first).getAllByRole("link")[1]!;
  expect(link.hasAttribute("data-read")).toBe(false);

  expect(fireEvent.click(link, { ctrlKey: true })).toBe(true); // not cancelled: straight to the article
  expect(screen.queryByRole("dialog")).toBeNull();

  expect(within(first).getAllByRole("link")[1]!.hasAttribute("data-read")).toBe(
    true,
  );
  expect(
    within(second).getAllByRole("link")[1]!.hasAttribute("data-read"),
  ).toBe(true);
  expect(
    within(first)
      .getAllByRole("link")
      .filter((a) => a.hasAttribute("data-read")),
  ).toHaveLength(1);
});

test("a click opens the headline's sheet: its summary, and the way to the article", () => {
  fakeHost();
  const { container } = card("news.local", 4, 4);
  const row = within(container).getAllByRole("link")[0]!;

  expect(fireEvent.click(row)).toBe(false); // cancelled: the sheet opens instead

  const sheet = screen.getByRole("dialog");
  expect(
    within(sheet).getByRole("heading", { name: "ERT headline 1" }),
  ).toBeTruthy();
  expect(within(sheet).getByText("ERT · 30 min")).toBeTruthy();
  expect(within(sheet).getByText("What happened in ERT story 1.")).toBeTruthy();
  const read = within(sheet).getByRole("link", { name: "Read the article" });
  expect([
    read.getAttribute("href"),
    read.getAttribute("target"),
    read.getAttribute("rel"),
  ]).toEqual(["https://ert.test/1", "_blank", "noopener noreferrer"]);
  expect(row.hasAttribute("data-read")).toBe(true);
});

test("the sheet shows the whole summary, a paragraph each", () => {
  fakeHost();
  const second = `Then ${"the story goes on ".repeat(80).trim()}.`;
  const long = {
    ...article(1, "ERT", 0.5),
    summary: `What happened first.\n${second}`,
  };
  const { container } = render(
    <FEED.card
      entity={feed("news.local", "Local", [long])}
      size={{ w: 4, h: 4 }}
    />,
  );
  fireEvent.click(within(container).getAllByRole("link")[0]!);

  const sheet = screen.getByRole("dialog");
  expect(within(sheet).getByText("What happened first.").tagName).toBe("P");
  expect(within(sheet).getByText(second).tagName).toBe("P");
});

test("Previous, Next and the arrow keys step through the list, past a card's rows, up to its ends", () => {
  fakeHost();
  const { container } = card("news.world", 4, 2); // two rows of twelve headlines
  const rows = within(container).getAllByRole("link");
  expect(rows).toHaveLength(2);
  const title = () =>
    within(screen.getByRole("dialog")).getByRole("heading").textContent;

  fireEvent.click(rows[1]!);
  expect(title()).toBe("BBC headline 2");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(title()).toBe("BBC headline 3"); // beyond the card's rows
  const sheet = screen.getByRole("dialog");
  fireEvent.keyDown(sheet, { key: "ArrowRight" });
  expect(title()).toBe("BBC headline 4");
  fireEvent.keyDown(sheet, { key: "ArrowLeft" });
  expect(title()).toBe("BBC headline 3");
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  expect(title()).toBe("BBC headline 2");
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  expect(title()).toBe("BBC headline 1");
  expect(document.activeElement).toBe(
    within(sheet).getByRole("link", { name: /Read the article/ }),
  ); // not lost with the disabled button
  fireEvent.keyDown(sheet, { key: "ArrowLeft" }); // the first stays
  expect(title()).toBe("BBC headline 1");
  expect(
    (screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.keyDown(document.body, { key: "ArrowRight" }); // a key outside the sheet is not its
  expect(title()).toBe("BBC headline 1");
  expect(JSON.parse(localStorage.getItem("shelter.news")!).read).toHaveLength(
    4,
  ); // each one shown is read
});

test("the sheet follows its article as a poll changes the list, and keeps one that left it", () => {
  const host = fakeHost([feed("news.world", "World", WORLD)]);
  const { container } = render(<Card ui={NewsUi} id="news.world" />);
  fireEvent.click(within(container).getAllByRole("link")[1]!);
  const title = () =>
    within(screen.getByRole("dialog")).getByRole("heading").textContent;
  expect(title()).toBe("BBC headline 2");

  act(() =>
    host.setValue("news.world", {
      items: [article(99, "BBC", 0), ...WORLD],
      count: 13,
    }),
  );
  expect(title()).toBe("BBC headline 2");
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowRight" });
  expect(title()).toBe("BBC headline 3");

  act(() =>
    host.setValue("news.world", { items: WORLD.slice(0, 2), count: 2 }),
  );
  expect(title()).toBe("BBC headline 3");
  expect(
    (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

test("the last headline's sheet stops at its end", () => {
  fakeHost();
  const { container } = render(
    <FEED.detail entity={feed("news.local", "Local", LOCAL)} />,
  );
  fireEvent.click(within(container).getAllByRole("link").at(-1)!);
  expect(
    (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowRight" }); // the last stays
  expect(
    within(screen.getByRole("dialog")).getByRole("heading", {
      name: "ERT headline 3",
    }),
  ).toBeTruthy();
});

test("a card counts and dots what the hub found since the group was last shown", () => {
  fakeHost([feed("news.world", "World", WORLD)]);
  seen({ "news.world": 4 }, [WORLD[0]!.link]); // showed items up to 4 h old; the newest is read

  const { container } = card("news.world", 4, 4);

  // 3 h and 1 h old, the 1 h one read: one new.
  expect(screen.getByText("1 new")).toBeTruthy();
  const rows = within(container).getAllByRole("link");
  // The count takes a line: four rows fit where five did.
  expect(rows.map((r) => r.querySelector("[data-new]") !== null)).toEqual([
    false,
    true,
    false,
    false,
  ]);
});

test("a group never shown on this device has nothing new", () => {
  fakeHost();
  const { container } = card("news.world", 4, 4);
  expect(container.querySelector("[data-new]")).toBeNull();
  expect(screen.queryByText(/new$/)).toBeNull();
});

test("showing the group keeps its dots for the visit, then clears them", () => {
  const world = feed("news.world", "World", WORLD);
  fakeHost([world]);
  seen({ "news.world": 4 });

  const open = render(<FEED.detail entity={world} />);
  expect(open.container.querySelectorAll("[data-new]")).toHaveLength(2); // still, though now recorded
  open.unmount();

  const { container } = card("news.world", 4, 4);
  expect(container.querySelector("[data-new]")).toBeNull();
  expect(screen.queryByText(/new$/)).toBeNull();
});

test("an item that arrives while the group shows is dotted, and not new afterwards", () => {
  const host = fakeHost([feed("news.world", "World", WORLD)]);
  seen({ "news.world": 4 });
  const open = render(<Detail ui={NewsUi} id="news.world" />);
  expect(open.container.querySelectorAll("[data-new]")).toHaveLength(2);

  const arrived = article(99, "BBC", -1 / 60); // the hub's clock runs a minute ahead
  act(() =>
    host.setValue("news.world", {
      items: [arrived, ...WORLD],
      count: WORLD.length + 1,
    }),
  );
  expect(open.container.querySelectorAll("[data-new]")).toHaveLength(3);
  open.unmount();

  const { container } = render(<Card ui={NewsUi} id="news.world" />);
  expect(container.querySelector("[data-new]")).toBeNull();
});

test("the page dots the new items of the groups it shows", () => {
  fakeHost([
    feed("news.world", "World", WORLD.slice(0, 3)),
    feed("news.local", "Local", LOCAL),
  ]);
  seen({ "news.world": 2, "news.local": 2 });
  render(<Page />);

  const rows = screen.getAllByRole("link");
  expect(
    titles(screen.getByRole("list")).filter((_, i) =>
      rows[i]!.querySelector("[data-new]"),
    ),
  ).toEqual(["ERT headline 1", "BBC headline 1"]);
});

test("the page has All and a tab per group; All merges them in date order", () => {
  fakeHost(
    [
      feed("news.world", "World", WORLD.slice(0, 3)),
      feed("news.local", "Local", LOCAL),
    ],
    { role: "guest" },
  );
  render(<Page />);

  const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
  expect(tabs).toEqual(["All", "World", "Local"]);
  expect(
    screen.getByRole("tab", { name: "All" }).getAttribute("aria-selected"),
  ).toBe("true");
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

  fireEvent.mouseDown(screen.getByRole("tab", { name: "Local" }), {
    button: 0,
  });
  expect(
    screen.getByRole("tab", { name: "Local" }).getAttribute("aria-selected"),
  ).toBe("true");
  expect(titles(screen.getByRole("list"))).toEqual([
    "ERT headline 1",
    "ERT headline 2",
    "ERT headline 3",
  ]);
});

test("All stays All beside a group named Undefined, and counts a tracked link once", () => {
  const tracked = {
    ...LOCAL[0]!,
    id: "other-guid",
    link: `${LOCAL[0]!.link}?utm_source=rss#top`,
  };
  fakeHost([
    feed("news.undefined", "Undefined", [tracked]),
    feed("news.local", "Local", LOCAL),
  ]);
  render(<Page />);

  expect(
    screen.getByRole("tab", { name: "All" }).getAttribute("aria-selected"),
  ).toBe("true");
  expect(titles(screen.getByRole("list"))).toEqual([
    "ERT headline 1",
    "ERT headline 2",
    "ERT headline 3",
  ]);
});

test("the page shows only its own connection's groups", () => {
  fakeHost([
    feed("news.world", "World", WORLD.slice(0, 1)),
    feed("news_2.local", "Local", LOCAL),
  ]);
  render(<Page />);

  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
    "All",
    "World",
  ]);
  expect(titles(screen.getByRole("list"))).toEqual(["BBC headline 1"]);
});

test("two articles that share a guid both show, each its own row", () => {
  fakeHost();
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  onTestFinished(() => errors.mockRestore());
  const twins = [
    article(1, "BBC", 1),
    { ...article(2, "BBC", 2), id: "BBC-1" },
  ];
  const { container } = render(
    <FEED.card
      entity={feed("news.world", "World", twins)}
      size={{ w: 4, h: 4 }}
    />,
  );
  expect(titles(container)).toEqual(["BBC headline 1", "BBC headline 2"]);
  expect(errors).not.toHaveBeenCalled(); // React's duplicate key warning
});

test("the detail lists every item; an empty group says so", () => {
  fakeHost([
    feed("news.world", "World", WORLD),
    feed("news.quiet", "Quiet", []),
  ]);
  const world = render(
    <FEED.detail entity={feed("news.world", "World", WORLD)} />,
  ).container;
  expect(within(world).getAllByRole("link")).toHaveLength(12);
  const quiet = render(
    <FEED.detail entity={feed("news.quiet", "Quiet", [])} />,
  ).container;
  expect(quiet.textContent).toBe("No headlines yet");
});

test("labels are in Greek too", () => {
  fakeHost([feed("news.world", "World", WORLD.slice(0, 1))], { locale: "el" });
  render(<Page />);
  expect(screen.getByRole("tab", { name: "Όλα" })).toBeTruthy();
  expect(screen.getByText(/BBC · 1 ώρ\./)).toBeTruthy();
});

test("a group is faintly toned while it has something new, and not once it is read", () => {
  const world = feed("news.world", "World", WORLD);
  expect(FEED.tone(world)).toBeNull(); // never shown here
  seen({ "news.world": 4 });
  const fresh = FEED.tone(world);
  expect(fresh?.level).toBeLessThan(0.5);
  seen({ "news.world": 4 }, [WORLD[0]!.link, WORLD[1]!.link]);
  expect(FEED.tone(world)).toBeNull();
  seen({ "news.world": 0 });
  expect(FEED.tone(world)).toBeNull();
});
