// The frame on phones and desktops (slice 25a).
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

test("home", async ({ page }) => {
  await openShell(page, "/#/");
  await expect(page.getByRole("banner").getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.locator('[data-card="k8s.pods"]')).toBeVisible();
  await checkScreen(page, "home");
});

test("a page", async ({ page }) => {
  await openShell(page, "/#/page/automation.automations");
  await expect(page.getByRole("banner").getByRole("heading", { name: "Automations" })).toBeVisible();
  await expect(page.getByText("Movie night").first()).toBeVisible();
  await checkScreen(page, "page");
});

test("pairing", async ({ page }) => {
  await openShell(page, "/#/", { unpaired: true });
  await expect(page.getByLabel("pairing code")).toHaveText("482 913");
  await checkScreen(page, "pairing");
});

test("a guest sees no chat or settings", async ({ page }) => {
  await openShell(page, "/#/", { role: "guest" });
  await expect(page.getByRole("banner").getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Assistant" })).toHaveCount(0);
});

test("the browser's bars take the header's colour and follow the system's scheme", async ({ page }) => {
  await openShell(page, "/#/");
  const colour = page.locator('meta[name="theme-color"]');
  // The build's minifier writes the tokens in hex.
  await page.emulateMedia({ colorScheme: "light" });
  await expect(colour).toHaveAttribute("content", "#fbfbfc");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(colour).toHaveAttribute("content", "#0c0c0e");
});
