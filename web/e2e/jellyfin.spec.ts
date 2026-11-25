// The Jellyfin library's page and its card.
import { expect, test, type Page } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";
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
  await checkScreen(page, "jellyfin-home");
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
  await expect(lib.getByRole("button", { name: /Stalker/ })).toBeVisible();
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
