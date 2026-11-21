// The Jellyfin page on the TV at 1920×1080 (slice 28e). The library's card is not on the
// TV's home: an entity its page lists lives on that page.
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";
import { LIB } from "./jellyfin";

test("the library's home, a series and a film", async ({ page }) => {
  await openShell(page, "/tv/", { jellyfin: true });
  await expect(page.locator("[data-idle]")).toBeVisible();
  await page.keyboard.press("ArrowDown"); // wakes the controls
  await page.getByRole("button", { name: "Jellyfin" }).click();
  const lib = page.locator(`[data-page="${LIB}"]`);
  await expect(lib.getByRole("heading", { name: "Recently added in Shows" })).toBeVisible();
  await checkScreen(page, "tv-jellyfin-home");

  await lib.getByRole("button", { name: /^The Office/ }).click();
  await expect(lib.getByRole("heading", { name: "The Office" })).toBeVisible();
  await checkScreen(page, "tv-jellyfin-series");

  await page.keyboard.press("Escape"); // Back on a keyboard: the page's home again
  await lib.getByRole("button", { name: /^The 400 Blows/ }).first().click();
  await expect(lib.getByRole("button", { name: "Resume from 20:00" })).toBeVisible();
  await checkScreen(page, "tv-jellyfin-film");
});

test("a library's grid and search", async ({ page }) => {
  await openShell(page, "/tv/", { jellyfin: true });
  await expect(page.locator("[data-idle]")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.getByRole("button", { name: "Jellyfin" }).click();
  const lib = page.locator(`[data-page="${LIB}"]`);
  await lib.getByRole("tab", { name: "Libraries" }).click();
  await expect(lib.getByRole("button", { name: /Stalker/ })).toBeVisible();
  await checkScreen(page, "tv-jellyfin-libraries");

  await lib.getByRole("tab", { name: "Search" }).click();
  const field = lib.getByRole("searchbox", { name: "Search" });
  await field.click(); // OK on the field: the keyboard's turn
  await field.fill("the");
  await field.press("Enter");
  await expect(lib.getByRole("tab", { name: "Search", selected: true })).toBeVisible();
  await expect(lib.getByRole("button", { name: /^The 400 Blows/ })).toBeVisible();
  await checkScreen(page, "tv-jellyfin-search");
});
