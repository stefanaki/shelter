// The system map: the hub, its plugins and connections, and their entities by kind.
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

test("the map", async ({ page }) => {
  await openShell(page, "/#/system", { jellyfin: true });
  await expect(page.getByText("Hub", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Libraries: \d+$/).first()).toBeVisible();
  await checkScreen(page, "system");
});

test("a group opens and a connection shows its facts", async ({ page }) => {
  await openShell(page, "/#/system", { jellyfin: true });
  const libraries = page.getByText(/^Libraries: \d+$/).first();
  await libraries.click();
  await expect(page.getByText("jellyfin.library").first()).toBeVisible();
  await page.getByText("TP-Link Tapo").last().click();
  const facts = page.getByRole("region", { name: "TP-Link Tapo" });
  await expect(facts).toContainText("Working");
  await facts.getByRole("button", { name: "Close" }).click();
  await expect(facts).toHaveCount(0);
});

test("settings lead to the map", async ({ page }) => {
  await openShell(page, "/#/settings");
  await page.getByRole("button", { name: "System map" }).click();
  await expect(page).toHaveURL(/#\/system$/);
  await expect(page.getByText("Hub", { exact: true })).toBeVisible();
});

test("a guest gets no map", async ({ page }) => {
  await openShell(page, "/#/system", { role: "guest" });
  await expect(page.getByText("Hub", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Go home" })).toBeVisible();
});
