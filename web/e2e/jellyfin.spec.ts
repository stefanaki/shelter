// The Jellyfin page and the library's card (slice 28e).
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";
import { FILM_ID, LIB } from "./jellyfin";

const at = (...path: string[]) => ["/#/page", LIB, ...path.map(encodeURIComponent)].join("/");

test("the library's home: the hero, then the shelves", async ({ page }) => {
  await openShell(page, at(), { jellyfin: true });
  const lib = page.locator(`[data-page="${LIB}"]`);
  await expect(lib.getByRole("heading", { name: "Recently added in Shows" })).toBeVisible();
  await expect(lib.getByRole("tab", { name: "Home", selected: true })).toBeVisible();
  await checkScreen(page, "jellyfin-home");
});

test("a series, from its tile: the next episode, the seasons and where to play", async ({ page }) => {
  await openShell(page, at(), { jellyfin: true });
  const lib = page.locator(`[data-page="${LIB}"]`);
  await lib.getByRole("button", { name: /^The Office/ }).click();
  await expect(lib.getByRole("heading", { name: "The Office" })).toBeVisible();
  await expect(lib.getByRole("tab", { name: "Season 1", selected: true })).toBeVisible();
  await expect(lib.getByRole("button", { name: /^Living room TV/ })).toBeVisible();
  await checkScreen(page, "jellyfin-series");
  await lib.getByRole("tab", { name: "Season 2" }).click();
  await expect(lib.getByRole("list", { name: "Season 2" })).toBeVisible();
});

test("a film: resume, from the start, and mark watched", async ({ page }) => {
  await openShell(page, at("item", FILM_ID), { jellyfin: true });
  const lib = page.locator(`[data-page="${LIB}"]`);
  await expect(lib.getByRole("button", { name: "Resume from 20:00" })).toBeVisible();
  await expect(lib.getByRole("button", { name: "Mark watched" })).toBeVisible();
  await checkScreen(page, "jellyfin-film");
});

test("a library's grid, and search", async ({ page }) => {
  await openShell(page, at("libraries"), { jellyfin: true });
  const lib = page.locator(`[data-page="${LIB}"]`);
  await expect(lib.getByRole("button", { name: /Stalker/ })).toBeVisible();
  await checkScreen(page, "jellyfin-libraries");
  await lib.getByRole("tab", { name: "Search" }).click();
  await lib.getByRole("searchbox", { name: "Search" }).fill("the");
  await lib.getByRole("searchbox", { name: "Search" }).press("Enter");
  await expect(lib.getByRole("button", { name: /^The 400 Blows/ })).toBeVisible();
  await checkScreen(page, "jellyfin-search");
});

test("a library sorted by release date, unwatched only, and back to it from a film", async ({ page }) => {
  await openShell(page, at("libraries"), { jellyfin: true });
  const lib = page.locator(`[data-page="${LIB}"]`);
  await lib.getByRole("radio", { name: "Release date" }).click();
  await lib.getByRole("switch", { name: "Unwatched only" }).click();
  await expect(lib.getByRole("button", { name: /Stalker/ })).toHaveCount(0);
  await expect(lib.getByRole("button").filter({ hasText: /\d{4}/ }).first()).toContainText("Wings of Desire");
  await expect(lib.getByRole("switch", { name: "Unwatched only" })).toBeChecked();
  await checkScreen(page, "jellyfin-libraries-sorted");

  await lib.getByRole("button", { name: /^The 400 Blows/ }).click();
  await expect(lib.getByRole("button", { name: "Resume from 20:00" })).toBeVisible();
  await page.goBack();
  await expect(lib.getByRole("radio", { name: "Release date" })).toHaveAttribute("aria-checked", "true");
  await expect(lib.getByRole("switch", { name: "Unwatched only" })).toBeChecked();
});

test("the library's card opens an item in the page", async ({ page }) => {
  await openShell(page, "/#/", { jellyfin: true });
  const card = page.locator(`[data-card="${LIB}"]`);
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByRole("heading", { name: "Continue watching" })).toBeVisible();
  await checkScreen(page, "jellyfin-dashboard");
  await expect(card).toHaveScreenshot("jellyfin-card.png");
  await card.getByRole("button", { name: /^The 400 Blows/ }).click();
  await expect(page.locator(`[data-page="${LIB}"]`).getByRole("button", { name: "Resume from 20:00" })).toBeVisible();
});
