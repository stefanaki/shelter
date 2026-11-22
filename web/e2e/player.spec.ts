// The mini-player and the command palette (slice 25c); the web player (slice 40d).
import { expect, test } from "@playwright/test";
import { checkScreen, expectCentred } from "./checks";
import { openShell } from "./hub";

test("the mini-player opens the player's detail", async ({ page }, info) => {
  await openShell(page, "/#/settings");
  const mini = page.locator("[data-mini-player]");
  await expect(mini).toContainText("So What");
  // From md it is a pill in the middle of the header, and the detail a popover under it.
  if (info.project.name.startsWith("desktop")) await expectCentred(page.getByRole("banner").locator("[data-mini-player]"), page.getByRole("banner"));
  await page.getByRole("button", { name: "Now playing: So What" }).click();
  await expect(page.locator("[data-now-playing]")).toBeVisible();
  await checkScreen(page, "player-detail");
});

test("the command palette finds an entity", async ({ page }, info) => {
  await openShell(page, "/#/settings/devices");
  await expect(page.getByText("Living room TV")).toBeVisible();
  if (info.project.name === "phone") await page.getByRole("button", { name: "Search" }).click();
  else await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search pages/).fill("desk");
  await expect(page.getByRole("option", { name: "Desk lamp" })).toBeVisible();
  await checkScreen(page, "palette");
});

test("the chat has no mini-player", async ({ page }) => {
  await openShell(page, "/#/chat");
  await expect(page.getByRole("banner").getByRole("heading", { name: "Assistant" })).toBeVisible();
  await expect(page.locator("[data-mini-player]")).toHaveCount(0);
});

test("a film the hub plays on this device fills the screen", async ({ page }) => {
  await openShell(page, "/#/", { webPlayer: "film" });
  const player = page.getByRole("dialog", { name: "The 400 Blows" });
  await expect(player).toBeVisible();
  const video = player.locator("video");
  // Playing or held for a tap, it is then paused, so the bars stay and the frame holds.
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2);
  await video.evaluate((v: HTMLVideoElement) => v.pause());
  await expect(player.locator("[data-player-bar]")).toBeVisible();
  await expect(player.getByRole("button", { name: "Close the player" })).toBeVisible();
  await checkScreen(page, "web-player");

  await page.keyboard.press("Escape");
  await expect(player).toHaveCount(0);
});
