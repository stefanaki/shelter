// Settings: each tab, and the forms to add and change a connection (slices 26, 42c2, 42d2, 42d3,
// 42e).
import { expect, test, type Locator, type Page } from "@playwright/test";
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
  await form.getByRole("button", { name: /Advanced/ }).click();
  await form.getByLabel("Poll interval").fill("2");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("At least 5")).toBeVisible();
  await checkScreen(page, "settings-connection-form");
});

/** Opens the change form of the connection `id`, listed with stored lists of models. */
async function changeForm(page: Page, id: string): Promise<Locator> {
  await openShell(page, "/#/settings/connections", { forms: true });
  await page.getByRole("listitem").filter({ hasText: id }).getByRole("button", { name: "Change settings" }).click();
  return page.getByRole("dialog");
}

test("PipeWire's settings form: outputs as rows", async ({ page }) => {
  const form = await changeForm(page, "pipewire");
  await expect(form.getByRole("list", { name: "Outputs" }).getByRole("button", { name: /^headset/ })).toBeVisible();
  await checkScreen(page, "settings-form-pipewire");
});

test("a PipeWire output's screen", async ({ page }) => {
  const form = await changeForm(page, "pipewire");
  await form.getByRole("list", { name: "Outputs" }).getByRole("button", { name: /^headset/ }).click();
  await expect(form.getByText("Outputs: 2 of 2")).toBeVisible();
  await expect(form.getByLabel("Bluetooth address")).toHaveValue("AA:BB:CC:DD:EE:FF");
  await checkScreen(page, "settings-form-pipewire-output");
});

test("News' settings form, and a group's screen with its feeds as rows of inputs", async ({ page }) => {
  const form = await changeForm(page, "news");
  await expect(form.getByRole("list", { name: "Groups" }).getByRole("button", { name: /^World/ })).toBeVisible();
  await checkScreen(page, "settings-form-news");
  await form.getByRole("list", { name: "Groups" }).getByRole("button", { name: /^World/ }).click();
  const feeds = form.getByRole("group", { name: "Feeds" });
  await expect(feeds.getByLabel("URL").first()).toHaveValue("https://example.org/world.rss");
  await feeds.getByRole("button", { name: "Add" }).scrollIntoViewIfNeeded();
  await checkScreen(page, "settings-form-news-group");
});

test("Spotify's settings form", async ({ page }) => {
  const form = await changeForm(page, "spotify");
  const players = form.getByRole("list", { name: "Players" });
  await players.scrollIntoViewIfNeeded();
  await expect(players.getByRole("button", { name: /^den/ })).toBeInViewport();
  await checkScreen(page, "settings-form-spotify");
});

/** Opens the change form of the edge-case connection `id`. */
async function caseForm(page: Page, id: string): Promise<Locator> {
  await openShell(page, "/#/settings/connections", { cases: true });
  await page.getByRole("listitem").filter({ hasText: id }).getByRole("button", { name: "Change settings" }).click();
  return page.getByRole("dialog");
}

test("the Unions form: each union's variants above its fields", async ({ page }) => {
  const form = await caseForm(page, "unions");
  await expect(form.getByRole("radiogroup", { name: "Link" }).getByRole("radio", { name: "Wireless" })).toBeChecked();
  await expect(form.getByLabel("Ssid").first()).toHaveValue("home");
  await checkScreen(page, "settings-form-unions");
  await form.getByRole("radiogroup", { name: "Backup" }).scrollIntoViewIfNeeded();
  await checkScreen(page, "settings-form-unions-backup");
});

test("the Collections form: a map's rows and a tuple's inputs", async ({ page }) => {
  const form = await caseForm(page, "collections");
  await expect(form.getByRole("group", { name: "Limits" }).getByLabel("Key").first()).toHaveValue("cpu");
  const origin = form.getByRole("group", { name: "Origin" });
  await expect(origin.getByLabel("Item 1")).toHaveValue("37.98");
  await checkScreen(page, "settings-form-collections");
  await origin.getByLabel("Item 2").scrollIntoViewIfNeeded();
  await checkScreen(page, "settings-form-collections-origin");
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
