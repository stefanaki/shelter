// The screens the other TV specs leave out, at 1920×1080: pairing, and the
// Spotify, Automations and Cluster pages.
import { expect, test, type Page } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell, type HubOptions } from "./hub";

/** The TV's shell with its controls awake, on the page the rail names `name`. */
async function openPage(page: Page, name: string, options: HubOptions): Promise<void> {
  await openShell(page, "/tv/", options);
  await expect(page.locator("[data-idle]")).toBeVisible();
  await page.keyboard.press("ArrowDown"); // wakes the controls
  await page.getByRole("button", { name }).click();
}

test("pairing", async ({ page }) => {
  await openShell(page, "/tv/", { unpaired: true });
  await expect(page.getByLabel("pairing code")).toHaveText("482 913");
  await expect(page.getByRole("img", { name: /approve\/482913$/ })).toBeVisible();
  await checkScreen(page, "tv-pairing");
});

test("Spotify: home, a shelf's more and an album", async ({ page }) => {
  await openPage(page, "Spotify", { spotify: true });
  const music = page.locator('[data-page="spotify.music"]');
  await expect(music.getByRole("heading", { name: "Saved albums" })).toBeVisible();
  await checkScreen(page, "tv-spotify-home");

  await music.getByRole("button", { name: "More" }).nth(1).click();
  await expect(music.getByRole("heading", { name: "Your playlists" })).toBeVisible();
  await checkScreen(page, "tv-spotify-browse");

  await music.getByRole("button", { name: /^Late night/ }).first().click();
  await expect(music.getByRole("button", { name: "Shuffle play" })).toBeVisible();
  await checkScreen(page, "tv-spotify-album");
});

test("Spotify: search sends on the keyboard's OK", async ({ page }) => {
  await openPage(page, "Spotify", { spotify: true });
  const music = page.locator('[data-page="spotify.music"]');
  await music.getByRole("radio", { name: "Search" }).click();
  const field = music.getByRole("searchbox", { name: "Search Spotify" });
  await expect(field).toHaveAttribute("placeholder", "Songs, albums, artists, playlists");
  await field.click(); // as OK on the field: it takes the keys while typed in
  await field.fill("miles");
  await field.press("Enter");
  await expect(music.getByRole("radio", { name: "Songs" })).toBeVisible();
  await checkScreen(page, "tv-spotify-search");
});

test("Automations: the list and an automation's editor", async ({ page }) => {
  await openPage(page, "Automations", { automations: true });
  await expect(page.getByRole("link", { name: /Movie night/ })).toBeVisible();
  await checkScreen(page, "tv-automations");

  await page.getByRole("link", { name: /Morning/ }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Morning");
  await checkScreen(page, "tv-automation-editor");
});

test("Cluster", async ({ page }) => {
  await openPage(page, "Cluster", { cluster: true });
  const cluster = page.locator('[data-page="k8s.cluster"]');
  await expect(cluster.getByRole("cell", { name: "KubeProxyDown" })).toBeVisible();
  await expect(cluster.locator(".recharts-surface")).toHaveCount(2);
  await checkScreen(page, "tv-cluster");
});
