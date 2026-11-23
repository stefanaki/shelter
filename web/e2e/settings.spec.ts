// Settings: each tab, and the forms to add and change a connection (slices 26, 42c2, 42e).
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

const KITCHEN = { code: "482913", name: "Kitchen tablet", created_at: 0, expires_at: 9e9 };

test("connections", async ({ page }) => {
  await openShell(page, "/#/settings/connections");
  await expect(page.getByText("Open-Meteo did not answer; showing the last forecast")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reconnect" })).toBeVisible();
  await checkScreen(page, "settings-connections");
});

test("a connection's settings form", async ({ page }) => {
  await openShell(page, "/#/settings/connections");
  await page.getByRole("listitem").filter({ hasText: "tapo_desk" }).getByRole("button", { name: "Change settings" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByRole("group", { name: "Password" })).toContainText("Saved");
  await expect(form.getByRole("button", { name: "Remove 10.0.0.32" })).toBeVisible();
  await form.getByLabel("Poll seconds").fill("2");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("At least 5")).toBeVisible();
  await checkScreen(page, "settings-connection-form");
});

test("adding a connection", async ({ page }) => {
  await openShell(page, "/#/settings/connections");
  await page.getByRole("button", { name: "Add a connection" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("combobox", { name: "Plugin" }).click();
  await page.getByRole("option", { name: "Weather" }).click();
  await expect(form.getByRole("radiogroup", { name: "Temperature unit" })).toBeVisible();
  await checkScreen(page, "settings-add-connection");
});

test("a field's suggestions", async ({ page }) => {
  await openShell(page, "/#/settings/connections");
  await page.getByRole("button", { name: "Add a connection" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("combobox", { name: "Plugin" }).click();
  await page.getByRole("option", { name: "Webcam" }).click();
  await form.getByRole("button", { name: "Suggestions" }).click();
  await expect(page.getByRole("option", { name: /Logitech BRIO/ })).toBeVisible();
  await checkScreen(page, "settings-suggestions");
});

test("devices", async ({ page }) => {
  await openShell(page, "/#/settings/devices");
  await expect(page.getByText("Living room TV")).toBeVisible();
  await checkScreen(page, "settings-devices");
});

test("pairing", async ({ page }) => {
  await openShell(page, "/#/settings/pairing", { pending: [KITCHEN] });
  await expect(page.getByText("Kitchen tablet")).toBeVisible();
  await checkScreen(page, "settings-pairing");
});

test("approving a pairing", async ({ page }) => {
  await openShell(page, "/#/settings/pairing", { pending: [KITCHEN] });
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("dialog").getByLabel("Name")).toHaveValue("Kitchen tablet");
  await checkScreen(page, "settings-approve");
});

test("assistant", async ({ page }) => {
  await openShell(page, "/#/settings/agent", { agent: true });
  await expect(page.getByText("Model: qwen3:14b")).toBeVisible();
  await expect(page.getByText("Dim the lights for a film")).toBeVisible();
  await checkScreen(page, "settings-agent");
});

test("language", async ({ page }) => {
  await openShell(page, "/#/settings/language");
  await expect(page.getByRole("radio", { name: "English" })).toBeChecked();
  await checkScreen(page, "settings-language");
});
