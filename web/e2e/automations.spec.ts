// The Automations page, an automation's editor, a step's dialog and a new scene (slice 27e).
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

const PAGE = "/#/page/automation.automations";

test("the page lists scenes and automations", async ({ page }) => {
  await openShell(page, PAGE, { automations: true });
  await expect(page.getByRole("link", { name: /Movie night/ })).toBeVisible();
  await expect(page.getByText("Weekdays at 07:30 or when Athens · current.temperature falls below 4.5")).toBeVisible();
  await checkScreen(page, "automations");
});

test("an automation's editor: when, only if, steps and runs", async ({ page }) => {
  await openShell(page, `${PAGE}/automation/morning`, { automations: true });
  await expect(page.getByRole("heading", { name: "Morning" })).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Morning");
  await expect(page.getByLabel("Device")).toHaveText("Athens (weather.home)");
  await checkScreen(page, "automation-editor");

  await page.getByRole("heading", { name: "Steps" }).scrollIntoViewIfNeeded();
  await expect(page.getByText("1. tapo.set_light · Desk lamp · on · brightness 40")).toBeVisible();
  await expect(page.getByText("stopped: the hub restarted", { exact: false })).toBeAttached();
  await checkScreen(page, "automation-editor-steps");
});

test("a step's dialog, from the operation's form", async ({ page }) => {
  await openShell(page, `${PAGE}/automation/morning`, { automations: true });
  await page.getByRole("button", { name: "Change", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Step" });
  await expect(dialog.getByLabel("Action")).toHaveText("tapo.set_light");
  await expect(dialog.getByRole("radio", { name: "Desk lamp (tapo_desk.light)" })).toBeChecked();
  await dialog.getByLabel("Brightness").fill("500");
  await dialog.getByRole("button", { name: "OK" }).click();
  await expect(dialog.getByText("At most 100")).toBeVisible();
  await checkScreen(page, "automation-step");
});

test("a new scene", async ({ page }) => {
  await openShell(page, `${PAGE}/new`);
  await expect(page.getByRole("heading", { name: "New scene" })).toBeVisible();
  await expect(page.getByText("No steps yet.")).toBeVisible();
  await checkScreen(page, "automation-new-scene");
});
