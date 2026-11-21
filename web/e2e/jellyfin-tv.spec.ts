// The Jellyfin page on the TV at 1920×1080 (slice 28e). The library's card is not on the
// TV's home: an entity its page lists lives on that page.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell, pressRemote } from "./hub";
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

/** Presses `key` until the remote's focus is on `target`. */
async function moveTo(page: Page, target: Locator, key: string): Promise<void> {
  for (let i = 0; i < 6 && (await target.getAttribute("data-focused")) === null; i++) await pressRemote(page, key);
  await expect(target).toHaveAttribute("data-focused", "true");
}

test("the remote reaches a library's sort and the unwatched switch", async ({ page }) => {
  await openShell(page, "/tv/", { jellyfin: true });
  await expect(page.locator("[data-idle]")).toBeVisible();
  await page.keyboard.press("ArrowDown"); // wakes the controls
  // The rail, then the page, by the remote alone: a click would leave no focus to move from.
  await moveTo(page, page.getByRole("button", { name: "Home", exact: true }), "ArrowLeft");
  await moveTo(page, page.getByRole("button", { name: "Jellyfin" }), "ArrowDown");
  await pressRemote(page, "Enter");
  const lib = page.locator(`[data-page="${LIB}"]`);
  await moveTo(page, lib.getByRole("tab", { name: "Home" }), "ArrowRight");
  await moveTo(page, lib.getByRole("tab", { name: "Libraries" }), "ArrowRight");
  await pressRemote(page, "Enter");
  await expect(lib.getByRole("button", { name: /Stalker/ })).toBeVisible();

  const released = lib.getByRole("radio", { name: "Release date" });
  await moveTo(page, lib.getByRole("radio", { name: "Date added" }), "ArrowDown");
  await moveTo(page, released, "ArrowRight");
  await pressRemote(page, "Enter");
  await expect(released).toHaveAttribute("aria-checked", "true");
  const unwatched = lib.getByRole("switch", { name: "Unwatched only" });
  await moveTo(page, unwatched, "ArrowRight");
  await pressRemote(page, "Enter");
  await expect(unwatched).toBeChecked();
  await expect(lib.getByRole("button", { name: /Stalker/ })).toHaveCount(0);
  await checkScreen(page, "tv-jellyfin-libraries-sorted");
});
