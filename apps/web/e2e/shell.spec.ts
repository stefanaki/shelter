// The frame on phones and desktops: Home, a plugin page, pairing, a guest's view, the
// browser's bars and the command palette.
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

test("home", async ({ page }) => {
  await openShell(page, "/#/");
  await expect(
    page.getByRole("banner").getByRole("heading", { name: "Home" }),
  ).toBeVisible();
  await expect(page.locator('[data-card="fixture.humidity"]')).toBeVisible();
  // Drawn by the entry of its second type, the sensor's.
  await expect(page.locator('[data-card="fixture.hall"]')).toContainText("19");
  await expect(page.locator('[data-placeholder="notes.shopping"]')).toHaveText(
    "Shopping list: no view",
  );
  await expect(page.getByRole("link", { name: "Assistant" })).toBeVisible();
  await checkScreen(page, "home");
});

test("a page", async ({ page }) => {
  await openShell(page, "/#/page/fixture.rooms");
  await expect(
    page.getByRole("banner").getByRole("heading", { name: "Rooms" }),
  ).toBeVisible();
  await expect(
    page.locator('[data-page="fixture.rooms"]').getByText("Hall thermostat"),
  ).toBeVisible();
  await checkScreen(page, "page");
});

test("pairing", async ({ page }) => {
  await openShell(page, "/#/", { unpaired: true });
  await expect(page.getByLabel("pairing code")).toHaveText("482 913");
  await checkScreen(page, "pairing");
});

test("a guest sees no chat or settings, and only the pages for guests", async ({
  page,
}, info) => {
  await openShell(page, "/#/", { role: "guest" });
  await expect(
    page.getByRole("banner").getByRole("heading", { name: "Home" }),
  ).toBeVisible();
  await expect(page.locator('[data-card="fixture.humidity"]')).toBeVisible();
  await expect(page.locator('[data-card="fixture.hall"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Assistant" })).toHaveCount(0);
  // On a phone the pages are in a sheet behind the Pages tab.
  if (info.project.name.startsWith("phone"))
    await page.getByRole("button", { name: "Pages" }).click();
  await expect(page.getByRole("link", { name: "Lights" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Rooms" })).toHaveCount(0);
});

test("the browser's bars take the header's colour and follow the system's scheme", async ({
  page,
}) => {
  await openShell(page, "/#/");
  const colour = page.locator('meta[name="theme-color"]');
  // The build's minifier writes the tokens in hex.
  await page.emulateMedia({ colorScheme: "light" });
  await expect(colour).toHaveAttribute("content", "#fbfbfc");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(colour).toHaveAttribute("content", "#0c0c0e");
});

test("the command palette finds an entity", async ({ page }, info) => {
  await openShell(page, "/#/");
  await expect(page.locator('[data-card="fixture.desk"]')).toBeVisible();
  if (info.project.name.startsWith("phone"))
    await page.getByRole("button", { name: "Search" }).click();
  else await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search pages/).fill("desk");
  await expect(page.getByRole("option", { name: "Desk lamp" })).toBeVisible();
  await checkScreen(page, "palette");
});

test("the command palette scrolls with the theme's scrollbar", async ({
  page,
}, info) => {
  test.skip(
    info.project.name.startsWith("phone"),
    "the phone's palette fills the screen, and the list fits it",
  );
  await openShell(page, "/#/");
  await expect(page.locator('[data-card="fixture.desk"]')).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog");
  const viewport = dialog.locator("[data-slot=scroll-area-viewport]");
  const list = dialog.locator("[cmdk-list]");
  const overflow = (l: typeof list) =>
    l.evaluate((el) => el.scrollHeight - el.clientHeight);
  await expect.poll(() => overflow(viewport)).toBeGreaterThan(0);
  expect(await overflow(list)).toBeLessThanOrEqual(0);

  await page.keyboard.press("End");

  await expect(dialog.getByRole("option").last()).toBeInViewport();
  await viewport.hover();
  await checkScreen(page, "palette-scrolled");
});
