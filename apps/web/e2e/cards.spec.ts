// The fixture UI's and each plugin's cards at each size, the lamp's, the strip's and the plug's
// details, the TV's remote, and a card's call to the hub. Each plugin's own cases return with its slice.
import { expect, test, type Page } from "@playwright/test";
import { checkScreen, expectCentred } from "./checks";
import { CARDS, openShell, type HubOptions } from "./hub";

/** The sized cards in reading order, wrapped at `columns`. */
function pack(columns: number) {
  let x = 0;
  let y = 0;
  let row = 0;
  return CARDS.map(({ fixture, cells: [w, h] }) => {
    if (x + w > columns) {
      x = 0;
      y += row;
      row = 0;
    }
    const item = {
      entity: fixture.entity.id,
      x,
      y,
      w: Math.min(w, columns),
      h,
    };
    x += item.w;
    row = Math.max(row, h);
    return item;
  });
}

async function openCards(page: Page, options: HubOptions = {}) {
  const stored = {
    version: 1,
    layouts: { lg: pack(12), md: pack(8), sm: pack(4) },
    known: CARDS.map((c) => c.fixture.entity.id),
  };
  await page.addInitScript(
    (value) => localStorage.setItem("shelter.dashboard", value),
    JSON.stringify(stored),
  );
  await openShell(page, "/#/", { cards: true, ...options });
  for (const { fixture } of CARDS)
    await expect(
      page.locator(`[data-card="${fixture.entity.id}"]`),
    ).toBeVisible();
}

test("each card at its least, default and largest size", async ({ page }) => {
  await openCards(page);
  await checkScreen(page, "cards");
  for (const { fixture } of CARDS) {
    const card = page.locator(`[data-card="${fixture.entity.id}"]`);
    await card.scrollIntoViewIfNeeded();
    await expect(card).toHaveScreenshot(`card-${fixture.entity.id}.png`);
  }
});

for (const { name, screen } of [
  { name: "Desk lamp (min)", screen: "detail-lamp" },
  { name: "Strip (min)", screen: "detail-strip" },
  { name: "Machines (min)", screen: "detail-plug" },
  { name: "Speakers (min)", screen: "detail-speakers" },
]) {
  test(`the detail of ${name}`, async ({ page }) => {
    await openCards(page);
    await page.getByRole("button", { name: `Open ${name}` }).click();
    await expect(page.getByRole("dialog", { name })).toBeVisible();
    await checkScreen(page, screen);
  });
}

test("the TV's remote, centred in its detail", async ({ page }) => {
  await openCards(page);
  await page.getByRole("button", { name: "Open TV (min)" }).click();
  const dialog = page.getByRole("dialog", { name: "TV (min)" });
  await expect(dialog).toBeVisible();
  await expectCentred(dialog.getByRole("group", { name: "Arrows" }), dialog);
  await checkScreen(page, "detail-tv");
});

test("the camera: a still when small, live from the default size, live in its detail", async ({
  page,
}) => {
  await openCards(page);
  await expect(
    page.locator('[data-card="webcam.camera_min"] [data-video="still"] img'),
  ).toBeVisible();
  for (const size of ["default", "max"]) {
    await page
      .locator(`[data-card="webcam.camera_${size}"]`)
      .scrollIntoViewIfNeeded(); // it plays only while on screen
    await expect(
      page.locator(
        `[data-card="webcam.camera_${size}"] [data-video="live"][data-method="mjpeg"] img`,
      ),
    ).toBeVisible();
  }
  await page.getByRole("button", { name: "Open Camera (min)" }).click();
  const dialog = page.getByRole("dialog", { name: "Camera (min)" });
  await expect(
    dialog.locator('[data-video="live"][data-method="mjpeg"] img'),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Take a photo" }),
  ).toBeVisible();
  await page.mouse.move(0, 0);
  await checkScreen(page, "detail-camera");
});

test("a click on the camera's card watches it in the player", async ({
  page,
}) => {
  await openCards(page, { webPlayer: true });
  await page
    .locator('[data-card="webcam.camera_default"]')
    .scrollIntoViewIfNeeded();

  await page
    .locator('[data-card="webcam.camera_default"]')
    .getByRole("button", { name: /^Watch / })
    .click();

  const player = page.locator("[data-web-player]");
  await expect(player.locator('img[src*="/mjpeg"]')).toBeVisible();
  await expect(
    player.getByRole("button", { name: "Turn the sound on" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(player).toHaveCount(0);
});

test("watching from the camera's detail closes it, so the player takes the clicks", async ({
  page,
}) => {
  await openCards(page, { webPlayer: true });
  await page.getByRole("button", { name: "Open Camera (min)" }).click();
  // The player is a dialog named after the camera too: the detail is the one with the photo.
  const detail = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("button", { name: "Take a photo" }) });
  await expect(detail).toBeVisible();

  await detail.getByRole("button", { name: /^Watch / }).click();

  await expect(detail).toHaveCount(0);
  const player = page.locator("[data-web-player]");
  await player.getByRole("button", { name: "Close the player" }).click();
  await expect(player).toHaveCount(0);
});

test("a detail opened by a click shows no tooltip; the keyboard's focus does", async ({
  page,
}) => {
  await openCards(page);
  await page.getByRole("button", { name: "Open Desk lamp (min)" }).click();
  await expect(
    page.getByRole("dialog", { name: "Desk lamp (min)" }),
  ).toBeVisible();
  await expect(page.getByRole("tooltip")).toHaveCount(0);

  // On a phone the first Tab brings the focus into the drawer; the second moves it on.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("tooltip").first()).toHaveText(/./);
});

test("a card's control calls the hub, and the card draws the state that comes back", async ({
  page,
}) => {
  await openShell(page, "/#/");
  const lamp = page.locator('[data-card="fixture.desk"]');
  await expect(lamp).toHaveAttribute("data-tone", "");
  await lamp.getByRole("switch", { name: "On" }).click();
  await expect(lamp.getByRole("switch", { name: "On" })).not.toBeChecked();
  await expect(lamp).toContainText("Off");
  await expect(lamp).not.toHaveAttribute("data-tone");
});
