// The Spotify page, its views and the library's card (slice 28f).
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

const PAGE = "/#/page/spotify.music";
const ALBUM = "spotify.library:spotify:album:a0";

test("home: the shelves and the player things play on", async ({ page }) => {
  await openShell(page, PAGE, { spotify: true });
  await expect(page.getByRole("heading", { name: "Saved albums" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Desk speakers/ })).toBeVisible();
  await checkScreen(page, "spotify-home");
});

test("an album: its tracks, the one playing marked, with their actions", async ({ page }) => {
  await openShell(page, `${PAGE}/item/${encodeURIComponent(ALBUM)}`, { spotify: true });
  await expect(page.getByRole("heading", { name: "Kind of Blue" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Shuffle play" })).toBeVisible();
  await expect(page.locator('tr[aria-current="true"]')).toContainText("So What");
  await checkScreen(page, "spotify-album");
});

test("an artist: popular tracks and albums", async ({ page }) => {
  await openShell(page, `${PAGE}/item/${encodeURIComponent("spotify.library:spotify:artist:r0")}`, { spotify: true });
  await expect(page.getByRole("heading", { name: "Popular" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Albums", exact: true })).toBeVisible();
  await checkScreen(page, "spotify-artist");
});

test("search: the kinds found, songs first", async ({ page }) => {
  await openShell(page, `${PAGE}/search/miles`, { spotify: true });
  await expect(page.getByRole("searchbox", { name: "Search Spotify" })).toHaveValue("miles");
  await expect(page.getByRole("radio", { name: "Songs" })).toBeVisible();
  await checkScreen(page, "spotify-search");
  await page.getByRole("radio", { name: "Albums" }).click();
  await expect(page.getByRole("button", { name: /A Love Supreme/ })).toBeVisible();
  await checkScreen(page, "spotify-search-albums");
});

test("a shelf's more: all of it, a page at a time", async ({ page }) => {
  await openShell(page, `${PAGE}/browse/${encodeURIComponent("spotify.library:folder:playlists")}`, { spotify: true });
  await expect(page.getByRole("heading", { name: "Your playlists" })).toBeVisible();
  // The next page comes as the list's end comes within a screen.
  await page.locator("[data-scroll='main'] [data-radix-scroll-area-viewport]").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(page.getByRole("button", { name: /^Road trip 2/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  await checkScreen(page, "spotify-browse");
});

test("the queue: what plays and what plays next", async ({ page }) => {
  await openShell(page, `${PAGE}/queue`, { spotify: true });
  await expect(page.getByRole("heading", { name: "Next up" })).toBeVisible();
  await checkScreen(page, "spotify-queue");
});

test("devices: move playback to another player", async ({ page }) => {
  await openShell(page, `${PAGE}/devices`, { spotify: true });
  await expect(page.getByRole("button", { name: "Play here" })).toBeVisible();
  await checkScreen(page, "spotify-devices");
});

test("the library's card on the dashboard opens the page", async ({ page }) => {
  await openShell(page, "/#/", { spotify: true });
  const card = page.locator('[data-card="spotify.library"]');
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByRole("heading", { name: "Recently played" })).toBeVisible();
  await checkScreen(page, "spotify-card");
  await expect(card).toHaveScreenshot("spotify-card-only.png");
  await card.getByRole("button", { name: "See all" }).click();
  await expect(page).toHaveURL(/#\/page\/spotify\.music$/);
  await expect(page.getByRole("heading", { name: "Saved albums" })).toBeVisible();
});

test("the library's detail: its shelves scroll sideways inside the dialog", async ({ page }) => {
  await openShell(page, "/#/", { spotify: true });
  await page.getByRole("button", { name: "Open Spotify" }).click();
  const dialog = page.getByRole("dialog", { name: "Spotify" });
  await expect(dialog.getByText("Recently played")).toBeVisible();
  // Every scroll region, the body's and the shelves', fits the dialog's width.
  const wider = await dialog.evaluate((d) => {
    const right = d.getBoundingClientRect().right;
    return [...d.querySelectorAll("[data-radix-scroll-area-viewport]")].filter((v) => v.getBoundingClientRect().right > right + 0.5).length;
  });
  expect(wider).toBe(0);
  await checkScreen(page, "spotify-detail");
});
