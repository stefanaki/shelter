import { expect, test, type Page } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell, type SentCall } from "./hub";
import { FILM_ID, FILM_VIEW, LIB } from "./jellyfin";

const at = (...path: string[]) =>
  ["/#/page", LIB, ...path.map(encodeURIComponent)].join("/");
const library = (page: Page) => page.locator(`[data-page="${LIB}"]`);
const main = (page: Page) =>
  page.locator("[data-scroll='main'] [data-radix-scroll-area-viewport]");

test("the library's home: the toolbar, the hero, then the shelves", async ({
  page,
}) => {
  await openShell(page, at(), { jellyfin: true });
  const lib = library(page);
  await expect(
    lib.getByRole("heading", { name: "Recently added in Shows" }),
  ).toBeVisible();
  await expect(
    lib
      .getByRole("navigation", { name: "Sections" })
      .getByRole("link", { name: "Home" }),
  ).toHaveAttribute("aria-current", "page");
  const hero = lib.getByRole("region", { name: "The 400 Blows" });
  await expect(
    hero.getByRole("button", { name: "Resume from 20:00" }),
  ).toBeVisible();
  await expect(hero.getByRole("button", { name: "More info" })).toBeVisible();
  // The shelves reach the main column's edges, past the page's padding.
  const shelf = lib.locator("[data-media-shelf]").first();
  const column = page.locator("[data-scroll='main']");
  const [shelfBox, columnBox] = [
    (await shelf.boundingBox())!,
    (await column.boundingBox())!,
  ];
  expect(Math.abs(shelfBox.x - columnBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(shelfBox.width - columnBox.width)).toBeLessThanOrEqual(1);
  await checkScreen(page, "jellyfin-home");
});

test("a tile's long title takes two lines, whole; a poster's progress shows inside its art", async ({
  page,
}) => {
  await openShell(page, at(), { jellyfin: true });
  const lib = library(page);
  const long = lib
    .getByRole("button", { name: /^Aguirre, the Wrath of God/ })
    .first()
    .getByText("Aguirre, the Wrath of God", { exact: true });
  const title = await long.evaluate((el) => ({
    lines: el.clientHeight / parseFloat(getComputedStyle(el).lineHeight),
    cut: el.scrollHeight > el.clientHeight + 1,
  }));
  expect(title.lines).toBeGreaterThan(1.5);
  expect(title.cut).toBe(false);

  const watched = lib.getByRole("button", { name: /^The 400 Blows/ }).first();
  const { art, bar } = await watched.evaluate((tile) => {
    const box = (el: Element) => {
      const { left, right, top, bottom, height } = el.getBoundingClientRect();
      return { left, right, top, bottom, height };
    };
    return {
      art: box(tile.firstElementChild!),
      bar: box(tile.querySelector("[role='progressbar']")!),
    };
  });
  expect(bar.height).toBeGreaterThanOrEqual(3);
  // Clear of the art's rounded edges on every side.
  expect(bar.left).toBeGreaterThan(art.left);
  expect(bar.right).toBeLessThan(art.right);
  expect(bar.top).toBeGreaterThan(art.top);
  expect(bar.bottom).toBeLessThan(art.bottom);
});

test("the hero resumes its film on the screen chosen; More info opens it, Home still current", async ({
  page,
}) => {
  const calls: SentCall[] = [];
  await openShell(page, at(), { jellyfin: true, calls });
  const lib = library(page);
  const hero = lib.getByRole("region", { name: "The 400 Blows" });
  await hero.getByRole("button", { name: "Resume from 20:00" }).click();
  await expect
    .poll(() => calls.filter((c) => c.op === "media.player.play"))
    .toEqual([
      {
        target: "media.living",
        op: "media.player.play",
        args: { item: FILM_ID, resume: true },
      },
    ]);

  await hero.getByRole("button", { name: "More info" }).click();
  await expect(
    lib.getByRole("heading", { name: "The 400 Blows", level: 2 }),
  ).toBeVisible();
  await expect(
    lib
      .getByRole("navigation", { name: "Sections" })
      .getByRole("link", { name: "Home" }),
  ).toHaveAttribute("aria-current", "page");
});

test("a tile plays on hover with a pointer; a finger only opens it", async ({
  page,
}, info) => {
  const calls: SentCall[] = [];
  await openShell(page, at(), { jellyfin: true, calls });
  const lib = library(page);
  // The film is in Continue watching and in Recently added: the first is the one.
  const tile = lib.getByRole("button", { name: /^The 400 Blows/ }).first();
  await tile.hover();
  const play = lib.getByRole("button", { name: "Play The 400 Blows" }).first();
  if (info.project.name === "phone") {
    await expect(play).toBeHidden();
    return;
  }
  await expect(play).toBeVisible();
  await checkScreen(page, "jellyfin-tile-play");
  await play.click();
  await expect
    .poll(() => calls.filter((c) => c.op === "media.player.play"))
    .toEqual([
      {
        target: "media.living",
        op: "media.player.play",
        args: { item: FILM_ID, resume: true },
      },
    ]);
});

test("a series, from its tile: the way to it, the next episode and the seasons", async ({
  page,
}) => {
  await openShell(page, at(), { jellyfin: true });
  const lib = library(page);
  await lib.getByRole("button", { name: /^The Office/ }).click();
  await expect(lib.getByRole("heading", { name: "The Office" })).toBeVisible();
  await expect(
    lib
      .getByRole("navigation", { name: "Where you are" })
      .getByRole("link", { name: "Shows" }),
  ).toBeVisible();
  await expect(
    lib.getByRole("tab", { name: "Season 1", selected: true }),
  ).toBeVisible();
  await checkScreen(page, "jellyfin-series");
  await lib.getByRole("tab", { name: "Season 2" }).click();
  await expect(lib.getByRole("list", { name: "Season 2" })).toBeVisible();
});

test("a film: resume, from the start, and mark watched", async ({ page }) => {
  await openShell(page, at("item", FILM_ID), { jellyfin: true });
  const lib = library(page);
  await expect(
    lib.getByRole("button", { name: "Resume from 20:00" }),
  ).toBeVisible();
  await expect(lib.getByRole("button", { name: "Mark watched" })).toBeVisible();
  // The head over the film's backdrop, the cast and crew as faces under it.
  await expect(
    lib.locator("[data-media-backdrop] > [aria-hidden] img"),
  ).toBeVisible();
  const people = lib.locator("section", {
    has: page.getByRole("heading", { name: "Cast and crew" }),
  });
  await expect(people.getByRole("listitem")).toHaveCount(3);
  await expect(people.locator("img")).toHaveCount(1);
  await checkScreen(page, "jellyfin-film");
});

test("a guest opens the library page and can play a film", async ({ page }) => {
  await openShell(page, at("item", FILM_ID), { jellyfin: true, role: "guest" });
  const lib = library(page);
  await expect(
    lib.getByRole("heading", { name: "The 400 Blows" }),
  ).toBeVisible();
  await expect(
    lib.getByRole("button", { name: "Resume from 20:00" }),
  ).toBeEnabled();
});

test("a library from the toolbar: its count, sort, order and filter", async ({
  page,
}, info) => {
  await openShell(page, at(), { jellyfin: true });
  const lib = library(page);
  const sections = lib.getByRole("navigation", { name: "Sections" });
  // The phone folds the libraries into the sections' menu.
  if (info.project.name === "phone") {
    await sections.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Films" }).click();
  } else await sections.getByRole("link", { name: "Films" }).click();
  await expect(lib.getByText("7 films")).toBeVisible();
  await expect(
    lib.getByRole("button", { name: /^Watched Stalker/ }),
  ).toBeVisible();
  await checkScreen(page, "jellyfin-library");

  await lib.getByRole("button", { name: "Sort: Title" }).click();
  await page.getByRole("menuitemradio", { name: "Release date" }).click();
  await lib.getByRole("button", { name: "Unwatched" }).click();
  await expect(lib.getByText("6 films")).toBeVisible();
  await expect(lib.getByRole("button", { name: /Stalker/ })).toHaveCount(0);
  await expect(
    lib.getByRole("button").filter({ hasText: /\d{4}/ }).first(),
  ).toContainText("Wings of Desire");
  await checkScreen(page, "jellyfin-library-sorted");

  // The bar changed the place in place: Back leaves the library.
  await lib.getByRole("button", { name: /^Playtime/ }).click();
  await lib.getByRole("button", { name: "Back" }).click();
  await expect(lib.getByRole("button", { name: "Unwatched" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.goBack();
  await expect(
    lib.getByRole("heading", { name: "Recently added in Shows" }),
  ).toBeVisible();
});

test("Back from a film goes to the library at its scroll position", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "phone",
    "the phone's grid is taller than its view",
  );
  await page.setViewportSize({ width: 390, height: 500 });
  await openShell(page, at("library", FILM_VIEW), { jellyfin: true });
  const lib = library(page);
  await expect(lib.getByRole("button", { name: /^Playtime/ })).toBeVisible();
  await main(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
  // The end in view asks for the next page; its skeletons go once it comes.
  await expect(lib.locator("[aria-busy='true']")).toHaveCount(0);
  await expect(lib.getByRole("button", { name: "Load more" })).toHaveCount(0);
  await main(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect
    .poll(() => main(page).evaluate((el) => el.scrollTop))
    .toBeGreaterThan(100);
  const kept = await main(page).evaluate((el) => el.scrollTop);

  await lib.getByRole("button", { name: /^Playtime/ }).click();
  await expect(lib.getByRole("heading", { name: "Playtime" })).toBeVisible();
  await lib.getByRole("button", { name: "Back" }).click();
  await expect(lib.getByRole("button", { name: /^Playtime/ })).toBeVisible();
  await expect.poll(() => main(page).evaluate((el) => el.scrollTop)).toBe(kept);
});

test("search: hits as the person types, then the results by kind", async ({
  page,
}, info) => {
  await openShell(page, at(), { jellyfin: true });
  const lib = library(page);
  await expect(lib.getByRole("navigation", { name: "Sections" })).toBeVisible();
  if (info.project.name === "phone")
    await lib.getByRole("button", { name: "Search this page" }).click();
  const field = page.getByRole("combobox", { name: "Search films and shows" });
  await field.click();
  await field.pressSequentially("the");
  await expect(page.getByRole("option", { name: /^The Office/ })).toBeVisible();
  await field.press("Enter");

  await expect(
    lib.getByRole("heading", { name: "Results for “the”" }),
  ).toBeVisible();
  await expect(lib.getByRole("heading", { name: "Shows" })).toBeVisible();
  await checkScreen(page, "jellyfin-search");
  await lib.getByRole("radio", { name: /^Films/ }).click();
  await expect(lib.getByText("2 of 2")).toBeVisible();
  await expect(
    lib.getByRole("button", { name: /^The 400 Blows/ }),
  ).toBeVisible();
});

test("the library's card opens an item in the page", async ({ page }) => {
  await openShell(page, "/#/", { jellyfin: true });
  const card = page.locator(`[data-card="${LIB}"]`);
  await card.scrollIntoViewIfNeeded();
  await expect(
    card.getByRole("heading", { name: "Continue watching" }),
  ).toBeVisible();
  await checkScreen(page, "jellyfin-dashboard");
  await expect(card).toHaveScreenshot("jellyfin-card.png");
  await card.getByRole("button", { name: /^The 400 Blows/ }).click();
  await expect(
    library(page).getByRole("button", { name: "Resume from 20:00" }),
  ).toBeVisible();
});
