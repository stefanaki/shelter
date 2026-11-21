// The TV at 1920×1080 (slice 25d): home, a detail, idle and the player.
import { expect, test } from "@playwright/test";
import { checkScreen, expectCentred } from "./checks";
import { openShell } from "./hub";

test("idle", async ({ page }) => {
  await openShell(page, "/tv/");
  await expect(page.locator("[data-idle]")).toBeVisible();
  await checkScreen(page, "tv-idle");
});

test("home and a detail", async ({ page }) => {
  await openShell(page, "/tv/");
  await expect(page.locator("[data-idle]")).toBeVisible();
  await page.keyboard.press("ArrowDown"); // wakes the controls
  await expect(page.locator('[data-tile="tapo_desk.light"][data-focused]')).toBeVisible();
  await checkScreen(page, "tv-home");

  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Desk lamp" })).toBeVisible();
  await checkScreen(page, "tv-detail");
  await page.keyboard.press("Escape"); // Back on a keyboard
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator('[data-tile="tapo_desk.light"][data-focused]')).toBeVisible();
});

test("the rebuilt cards on the shelves", async ({ page }) => {
  await openShell(page, "/tv/", { cards: true });
  await expect(page.locator("[data-idle]")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  for (const tile of ["tapo_desk.default", "pipewire.default", "weather.default", "screen.default", "lgtv.default", "webcam.default", "automation.default"])
    await expect(page.locator(`[data-tile="${tile}"]`)).toBeVisible();
  await checkScreen(page, "tv-cards");
});

test("a player's detail, with its controls in reach of the remote", async ({ page }) => {
  await openShell(page, "/tv/", { cards: true });
  await expect(page.locator("[data-idle]")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.locator('[data-tile="screen.default"]').click();
  const dialog = page.getByRole("dialog", { name: "Living room TV (default)" });
  await expect(dialog.locator("[data-now-playing]")).toContainText("The 400 Blows");
  await expect(dialog.getByRole("slider", { name: "Position" })).toBeVisible();
  await checkScreen(page, "tv-detail-player");
});

test("the LG TV's remote, centred in its detail", async ({ page }) => {
  await openShell(page, "/tv/", { cards: true });
  await expect(page.locator("[data-idle]")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.locator('[data-tile="lgtv.default"]').click();
  const dialog = page.getByRole("dialog", { name: "TV (default)" });
  await expect(dialog).toBeVisible();
  await expectCentred(dialog.getByRole("group", { name: "Arrows" }), dialog);
  await checkScreen(page, "tv-detail-lgtv");
});

test("the camera's full screen covers the whole app over its detail, and Back leaves it", async ({ page }) => {
  await openShell(page, "/tv/", { cards: true });
  await expect(page.locator("[data-idle]")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.locator('[data-tile="webcam.default"]').click();
  const dialog = page.getByRole("dialog", { name: "Camera (default)" });
  await dialog.getByRole("button", { name: "Full screen" }).click();
  const over = page.locator("body > [data-video][data-full]");
  await expect(over.locator("img")).toBeVisible();
  expect(await over.boundingBox()).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
  await page.mouse.move(0, 0);
  await checkScreen(page, "tv-camera-full");
  await page.keyboard.press("Escape"); // Back on a keyboard
  await expect(over).toHaveCount(0);
  await expect(dialog).toBeVisible();
});

test("the player", async ({ page }) => {
  await openShell(page, "/tv/", { play: true });
  await expect(page.locator("[data-player]")).toBeVisible();
  await expect(page.getByText("The 400 Blows")).toBeVisible();
  await checkScreen(page, "tv-player");
});
