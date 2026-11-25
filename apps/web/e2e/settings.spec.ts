// Settings: each tab, a connection's setup actions, and the forms to add and change a
// connection.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { ADDED, CONNECT_SPOTIFY, SPOTIFY_LOGIN } from "./admin";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

const KITCHEN = {
  code: "482913",
  name: "Kitchen tablet",
  created_at: 0,
  expires_at: 9e9,
};

test("connections", async ({ page }) => {
  await openShell(page, "/#/settings/connections");
  await expect(
    page.getByText("Open-Meteo did not answer; showing the last forecast"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: CONNECT_SPOTIFY.description }),
  ).toBeVisible();
  await checkScreen(page, "settings-connections");
});

test("a setup action that returns a URL opens it", async ({ page }) => {
  await page.route(`${SPOTIFY_LOGIN.url.split("?")[0]}**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<h1>Provider login</h1>",
    }),
  );
  await openShell(page, "/#/settings/connections");
  await page.getByRole("button", { name: CONNECT_SPOTIFY.description }).click();
  await expect(page).toHaveURL(SPOTIFY_LOGIN.url);
  await expect(
    page.getByRole("heading", { name: "Provider login" }),
  ).toBeVisible();
});

test("a guest is refused the kernel's operations", async ({ page }) => {
  await openShell(page, "/#/settings/connections", { role: "guest" });
  await expect(
    page.getByText("connections.list is for owners").first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: CONNECT_SPOTIFY.description }),
  ).toHaveCount(0);
});

test("a connection's settings form", async ({ page }) => {
  await openShell(page, "/#/settings/connections");
  await page
    .getByRole("listitem")
    .filter({ hasText: "tapo_desk" })
    .getByRole("button", { name: "Change settings" })
    .click();
  const form = page.getByRole("dialog");
  await expect(form.getByRole("group", { name: "Password" })).toContainText(
    "Saved",
  );
  await expect(
    form.getByRole("button", { name: "Remove 10.0.0.32" }),
  ).toBeVisible();
  await form.getByRole("button", { name: /Advanced/ }).click();
  await form.getByLabel("Poll interval").fill("2");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("At least 5")).toBeVisible();
  await checkScreen(page, "settings-connection-form");
});

/** Opens the change form of the plugin `name`'s connection, which holds its fullest settings. */
async function changeForm(page: Page, name: string): Promise<Locator> {
  await openShell(page, "/#/settings/connections", { forms: true });
  const row = page
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
  await row.getByRole("button", { name: "Change settings" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByRole("button", { name: "Save" })).toBeVisible();
  return form;
}

/** The form has no JSON field and no bordered box inside another, with its collapsed groups
 * closed and then open. It leaves them open. */
async function expectPlainForm(form: Locator): Promise<void> {
  const nested = () =>
    form.evaluate((dialog) => {
      const box = '[class~="border"]:not([class~="border-transparent"])';
      const inner = [...dialog.querySelectorAll(box)].filter((el) => {
        const outer = el.parentElement?.closest(box);
        return outer && outer !== dialog && dialog.contains(outer);
      });
      return inner.map((el) => el.outerHTML.slice(0, 80));
    });
  await expect(form.getByRole("button", { name: "Format" })).toHaveCount(0);
  expect(await nested()).toEqual([]);
  const closed = form.locator(
    'form [data-slot="collapsible-trigger"][aria-expanded="false"]',
  );
  while ((await closed.count()) > 0) await closed.first().click();
  await expect(form.getByRole("button", { name: "Format" })).toHaveCount(0);
  expect(await nested()).toEqual([]);
}

for (const [id, name] of Object.entries(ADDED)) {
  test(`add form: ${name}`, async ({ page }) => {
    await openShell(page, "/#/settings/connections", { forms: true });
    await page.getByRole("button", { name: "Add a connection" }).click();
    const form = page.getByRole("dialog");
    await form.getByRole("combobox", { name: "Plugin" }).click();
    await page.getByRole("option", { name, exact: true }).click();
    await expect(form.getByRole("button", { name: "Cancel" })).toBeVisible();
    await checkScreen(page, `settings-add-${id}`);
    await expectPlainForm(form);
  });
}

// PipeWire's, News' and Spotify's have tests of their own below.
for (const [id, name] of Object.entries(ADDED).filter(
  ([id]) => !["pipewire", "news", "spotify"].includes(id),
)) {
  test(`change form: ${name}`, async ({ page }) => {
    const form = await changeForm(page, name);
    await checkScreen(page, `settings-form-${id}`);
    await expectPlainForm(form);
  });
}

test("PipeWire's settings form: outputs as rows", async ({ page }) => {
  const form = await changeForm(page, "PipeWire");
  await expect(
    form
      .getByRole("list", { name: "Outputs" })
      .getByRole("button", { name: /^headset/ }),
  ).toBeVisible();
  await checkScreen(page, "settings-form-pipewire");
  await expectPlainForm(form);
});

test("a PipeWire output's screen", async ({ page }) => {
  const form = await changeForm(page, "PipeWire");
  await form
    .getByRole("list", { name: "Outputs" })
    .getByRole("button", { name: /^headset/ })
    .click();
  await expect(form.getByText("Outputs: 2 of 2")).toBeVisible();
  await expect(form.getByLabel("Bluetooth address")).toHaveValue(
    "AA:BB:CC:DD:EE:FF",
  );
  await checkScreen(page, "settings-form-pipewire-output");
  await expectPlainForm(form);
});

test("News' settings form, and a group's screen with its feeds as rows of inputs", async ({
  page,
}) => {
  const form = await changeForm(page, "News");
  await expect(
    form
      .getByRole("list", { name: "Groups" })
      .getByRole("button", { name: /^World/ }),
  ).toBeVisible();
  await checkScreen(page, "settings-form-news");
  await expectPlainForm(form);
  await form
    .getByRole("list", { name: "Groups" })
    .getByRole("button", { name: /^World/ })
    .click();
  const feeds = form.getByRole("group", { name: "Feeds" });
  await expect(feeds.getByLabel("URL").first()).toHaveValue(
    "https://example.org/world.rss",
  );
  await expectPlainForm(form);
  await feeds.getByRole("button", { name: "Add" }).scrollIntoViewIfNeeded();
  await checkScreen(page, "settings-form-news-group");
});

test("Spotify's settings form", async ({ page }) => {
  const form = await changeForm(page, "Spotify");
  await expect(
    form.getByRole("group", { name: "Spotify account" }),
  ).toContainText("Connected");
  await checkScreen(page, "settings-form-spotify-account");
  await expectPlainForm(form);
  const players = form.getByRole("list", { name: "Players" });
  await players.scrollIntoViewIfNeeded();
  await expect(players.getByRole("button", { name: /^den/ })).toBeInViewport();
  await checkScreen(page, "settings-form-spotify");
});

/** Opens the change form of the edge-case connection `id`. */
async function caseForm(page: Page, id: string): Promise<Locator> {
  await openShell(page, "/#/settings/connections", { cases: true });
  await page
    .getByRole("listitem")
    .filter({ hasText: id })
    .getByRole("button", { name: "Change settings" })
    .click();
  return page.getByRole("dialog");
}

test("the Unions form: each union's variants above its fields", async ({
  page,
}) => {
  const form = await caseForm(page, "unions");
  await expect(
    form
      .getByRole("radiogroup", { name: "Link" })
      .getByRole("radio", { name: "Wireless" }),
  ).toBeChecked();
  await expect(form.getByLabel("Ssid").first()).toHaveValue("home");
  await checkScreen(page, "settings-form-unions");
  await form
    .getByRole("radiogroup", { name: "Backup" })
    .scrollIntoViewIfNeeded();
  await checkScreen(page, "settings-form-unions-backup");
});

test("the Collections form: a map's rows and a tuple's inputs", async ({
  page,
}) => {
  const form = await caseForm(page, "collections");
  await expect(
    form.getByRole("group", { name: "Limits" }).getByLabel("Key").first(),
  ).toHaveValue("cpu");
  const origin = form.getByRole("group", { name: "Origin" });
  await expect(origin.getByLabel("Item 1")).toHaveValue("37.98");
  await checkScreen(page, "settings-form-collections");
  await origin.getByLabel("Item 2").scrollIntoViewIfNeeded();
  await checkScreen(page, "settings-form-collections-origin");
});

test("a field's suggestions", async ({ page }) => {
  await openShell(page, "/#/settings/connections");
  await page.getByRole("button", { name: "Add a connection" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("combobox", { name: "Plugin" }).click();
  await page.getByRole("option", { name: "Webcam" }).click();
  await form.getByRole("button", { name: "Suggestions" }).click();
  await expect(
    page.getByRole("option", { name: /Logitech BRIO/ }),
  ).toBeVisible();
  await checkScreen(page, "settings-suggestions");
});

test("devices", async ({ page }) => {
  await openShell(page, "/#/settings/devices");
  await expect(page.getByText("Living room TV")).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "On this phone" }),
  ).toBeVisible();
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
  await expect(page.getByRole("dialog").getByLabel("Name")).toHaveValue(
    "Kitchen tablet",
  );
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
