import { expect, test, type Page } from "@playwright/test";
import { checkScreen, expectCentred } from "./checks";
import { CARDS, openShell, type HubOptions } from "./hub";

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
  // One screenshot per card: under load, or writing baselines, 30 s is too few for them all.
  test.setTimeout(30_000 + CARDS.length * 1_000);
  await openCards(page);
  await checkScreen(page, "cards");
  for (const { fixture } of CARDS) {
    const card = page.locator(`[data-card="${fixture.entity.id}"]`);
    await card.scrollIntoViewIfNeeded();
    await expect(card).toHaveScreenshot(`card-${fixture.entity.id}.png`);
  }
});

const LIGHTS = ["tapo.strip", "zigbee.0x0017880108a1b2c3-light"];

for (const light of LIGHTS)
  test(`a light's card at each size: ${light}`, async ({ page }) => {
    await openCards(page);
    for (const size of ["min", "default", "max"] as const) {
      const card = page.locator(`[data-card="${light}_${size}"]`);
      await card.scrollIntoViewIfNeeded();
      await expect(card.getByRole("switch", { name: "Power" })).toBeVisible();
      await expect(
        card.getByRole("slider", { name: "Brightness" }),
      ).toBeVisible();
      const whole = size === "max";
      await expect(card.getByRole("slider", { name: "White" })).toHaveCount(
        whole ? 1 : 0,
      );
      // The SDK's named colours and a custom one, not a hex read out (D5).
      await expect(card.getByRole("radio", { name: "Blue" })).toHaveCount(
        whole ? 1 : 0,
      );
      await expect(card.getByLabel("Custom colour")).toHaveCount(whole ? 1 : 0);
      await expect(card).toHaveScreenshot(`light-${light}-${size}.png`);
    }
  });

for (const { name, screen } of [
  { name: "Desk lamp (min)", screen: "detail-lamp" },
  { name: "Strip (min)", screen: "detail-strip" },
  { name: "Machines (min)", screen: "detail-plug" },
  { name: "Speakers (min)", screen: "detail-speakers" },
  { name: "Ceiling (min)", screen: "detail-zigbee-light" },
  { name: "Washer (min)", screen: "detail-zigbee-switch" },
  { name: "Downstairs (min)", screen: "detail-zigbee-group" },
  { name: "Blind (min)", screen: "detail-zigbee-cover" },
  { name: "Hall (min)", screen: "detail-zigbee-sensor" },
  { name: "Under the sink (min)", screen: "detail-zigbee-leak" },
  { name: "Front door (min)", screen: "detail-zigbee-door" },
  { name: "Bedside (min)", screen: "detail-zigbee-remote" },
  { name: "Button (min)", screen: "detail-zigbee-button" },
  { name: "Entrance (min)", screen: "detail-zigbee-lock" },
  { name: "Garage (min)", screen: "detail-zigbee-lock-fewest" },
  { name: "Yard siren (min)", screen: "detail-zigbee-siren" },
  { name: "Attic siren (min)", screen: "detail-zigbee-siren-fewest" },
  { name: "Lounge (min)", screen: "detail-zigbee-climate" },
  { name: "Study (min)", screen: "detail-zigbee-radiator" },
  { name: "Loft (min)", screen: "detail-zigbee-climate-fewest" },
  { name: "Bedroom fan (min)", screen: "detail-zigbee-fan" },
  { name: "Office fan (min)", screen: "detail-zigbee-fan-speed" },
  { name: "Landing fan (min)", screen: "detail-zigbee-fan-fewest" },
  { name: "Garden valve (min)", screen: "detail-zigbee-valve" },
  { name: "Mains valve (min)", screen: "detail-zigbee-valve-leak" },
  { name: "Shed valve (min)", screen: "detail-zigbee-valve-fewest" },
  { name: "Pantry sensor (min)", screen: "detail-zigbee-device" },
  { name: "Repeater (min)", screen: "detail-zigbee-device-updating" },
  { name: "Unknown device (min)", screen: "detail-zigbee-device-fewest" },
]) {
  test(`the detail of ${name}`, async ({ page }) => {
    await openCards(page);
    await page.getByRole("button", { name: `Open ${name}` }).click();
    await expect(page.getByRole("dialog", { name })).toBeVisible();
    await checkScreen(page, screen);
  });
}

test("unlocking from a card asks first", async ({ page }) => {
  await openCards(page);
  await page
    .locator('[data-card="zigbee.0x00158d0007e3a5c1-lock_min"]')
    .getByRole("button", { name: "Unlock" })
    .click();
  const dialog = page.getByRole("alertdialog", {
    name: "Unlock Entrance (min)?",
  });
  await expect(dialog).toBeVisible();
  await checkScreen(page, "confirm-zigbee-unlock");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
});

test("a device's settings, controls and values in its detail", async ({
  page,
}) => {
  await openCards(page);
  await page
    .getByRole("button", { name: "Open Bedroom radiator (min)" })
    .click();
  const detail = page.getByRole("dialog", { name: "Bedroom radiator (min)" });
  const settings = detail.getByRole("region", { name: "Settings" });
  await settings
    .getByRole("heading", { name: "Settings" })
    .evaluate((h) => h.scrollIntoView({ block: "start" }));
  await checkScreen(page, "detail-zigbee-device-settings");
  const offset = detail.getByRole("textbox", {
    name: "Regulation setpoint offset",
  });
  await offset.fill("3");
  await expect(settings.getByRole("alert")).toHaveText(
    "Out of range: From -2.5 to 2.5 °C · steps of 0.1",
  );
  await checkScreen(page, "detail-zigbee-device-settings-invalid");
  await offset.press("Escape");
  await expect(offset).toHaveValue("0.5");
  await expect(detail).toBeVisible();
  await detail.getByRole("button", { name: "Diagnostics" }).click();
  await detail
    .getByRole("region", { name: "Controls" })
    .getByRole("heading", { name: "Controls" })
    .evaluate((h) => h.scrollIntoView({ block: "start" }));
  await checkScreen(page, "detail-zigbee-device-controls");
});

test("a lock's PIN codes in its device's detail, saved as a whole", async ({
  page,
}) => {
  await openCards(page);
  await page.getByRole("button", { name: "Open Back door lock (min)" }).click();
  const detail = page.getByRole("dialog", { name: "Back door lock (min)" });
  const codes = detail.getByRole("group", { name: "Pin code" });
  await codes
    .getByRole("heading", { name: "Pin code" })
    .evaluate((h) => h.scrollIntoView({ block: "start" }));
  await checkScreen(page, "detail-zigbee-device-pin");
  await codes.getByRole("textbox", { name: "User" }).fill("3");
  await codes
    .getByRole("radiogroup", { name: "User enabled" })
    .getByRole("radio", { name: "On" })
    .click();
  const pin = codes.getByLabel("PIN code", { exact: true });
  await pin.fill("0482");
  await expect(codes.getByRole("alert")).toHaveText(
    "Digits only, not starting with 0",
  );
  await expect(codes.getByRole("button", { name: "Save" })).toBeDisabled();
  await checkScreen(page, "detail-zigbee-device-pin-invalid");
  await pin.fill("4821");
  await codes.getByRole("button", { name: "Show PIN code" }).click();
  await expect(pin).toHaveValue("4821");
  await expect(pin).toHaveAttribute("type", "text");
  await checkScreen(page, "detail-zigbee-device-pin-changed");
  await pin.press("Escape");
  await expect(codes.getByRole("textbox", { name: "User" })).toHaveValue("");
  await expect(detail).toBeVisible();
});

test("a lock's note opens its device's detail at the codes, and Back comes back", async ({
  page,
}) => {
  await openCards(page);
  await page.getByRole("button", { name: "Open Entrance (min)" }).click();
  const lock = page.getByRole("dialog", { name: "Entrance (min)" });
  const link = lock.getByRole("button", { name: "Set codes and users" });
  await link.click();
  const device = page.getByRole("dialog", { name: "Entrance", exact: true });
  const codes = device.getByRole("group", { name: "Pin code" });
  await expect(codes).toBeFocused();
  await expect(codes).toBeInViewport();
  await expect(codes).toHaveAttribute("data-lit");
  await expect(codes).not.toHaveAttribute("data-lit", { timeout: 4000 });
  await checkScreen(page, "detail-zigbee-lock-codes");
  await page.keyboard.press("Escape");
  await expect(lock).toBeVisible();
  await expect(link).toBeFocused();
  await expect(link).toBeInViewport();
  await link.click();
  await device.getByRole("button", { name: "Back" }).click();
  await expect(link).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(lock).toHaveCount(0);
});

test("a light strip's gradient in its device's detail: a list of colours", async ({
  page,
}) => {
  await openCards(page);
  await page
    .getByRole("button", { name: "Open Lounge gradient (min)" })
    .click();
  const detail = page.getByRole("dialog", { name: "Lounge gradient (min)" });
  const gradient = detail.getByRole("group", { name: "Gradient" });
  await gradient
    .getByRole("heading", { name: "Gradient" })
    .evaluate((h) => h.scrollIntoView({ block: "start" }));
  await checkScreen(page, "detail-zigbee-device-list");
  await gradient.getByRole("button", { name: "Move Item 3 up" }).click();
  await gradient.getByRole("button", { name: "Add item" }).click();
  await expect(gradient.getByRole("textbox", { name: "Item 4" })).toBeFocused();
  await gradient.getByRole("textbox", { name: "Item 4" }).fill("#22c55e");
  await expect(gradient.getByRole("button", { name: "Save" })).toBeEnabled();
  await checkScreen(page, "detail-zigbee-device-list-changed");
});

test("a device's Zigbee2MQTT options, while Zigbee2MQTT waits for a restart", async ({
  page,
}) => {
  await openCards(page, { restartWaits: true });
  await page
    .getByRole("button", { name: "Open Lounge gradient (min)" })
    .click();
  const detail = page.getByRole("dialog", { name: "Lounge gradient (min)" });
  const options = detail.getByRole("region", { name: "Zigbee2MQTT options" });
  await options
    .getByRole("heading", { name: "Zigbee2MQTT options" })
    .evaluate((h) => h.scrollIntoView({ block: "start" }));
  await expect(
    options.getByRole("note", { name: "Zigbee2MQTT needs a restart" }),
  ).toBeVisible();
  await expect(
    options
      .getByRole("radiogroup", { name: "Hue native control" })
      .getByRole("radio", { name: "Default" }),
  ).toBeChecked();
  await checkScreen(page, "detail-zigbee-device-options");
  const transition = options.getByRole("textbox", { name: "Transition" });
  await transition.fill("-1");
  await expect(options.getByRole("alert")).toHaveText(
    "Out of range: At least 0 · steps of 0.1",
  );
  await checkScreen(page, "detail-zigbee-device-options-invalid");
  await transition.press("Escape");
  await expect(transition).toHaveValue("0.5");
  await expect(detail).toBeVisible();
  const identify = options.getByRole("group", { name: "Identify timeout" });
  await identify.evaluate((field) => field.scrollIntoView({ block: "center" }));
  await expect(identify.getByRole("textbox")).toHaveAttribute(
    "placeholder",
    "Default",
  );
  // At Zigbee2MQTT's default the slider has no value to draw: its bare track is the slider.
  const track = identify.getByRole("slider");
  await expect(track).toHaveAttribute("aria-valuetext", "Not set");
  await checkScreen(page, "detail-zigbee-device-options-default");
  await track.focus();
  await checkScreen(page, "detail-zigbee-device-options-bare-focus");
  const stateAction = options.getByRole("group", { name: "State action" });
  await stateAction.getByRole("radio", { name: "Off" }).click();
  await expect(stateAction.getByRole("status")).toHaveText("Saved");
  await stateAction.evaluate((field) =>
    field.scrollIntoView({ block: "center" }),
  );
  await checkScreen(page, "detail-zigbee-device-options-saved");
  // A click at the bare track's end sets the range's end, and the thumb takes the focus.
  await identify.evaluate((field) => field.scrollIntoView({ block: "center" }));
  const box = await track.boundingBox();
  if (box === null) throw new Error("the bare track is not drawn");
  await track.click({ position: { x: box.width - 1, y: box.height / 2 } });
  const thumb = identify.getByRole("slider", { name: "Identify timeout" });
  await expect(thumb).toHaveAttribute("aria-valuenow", "30");
  await expect(thumb).not.toHaveAttribute("aria-valuetext");
  await expect(thumb).toBeFocused();
  await expect(identify.getByRole("textbox")).toHaveValue("30");

  // The note leads to the restart card on the Pairing page, which takes the focus.
  await options
    .getByRole("note", { name: "Zigbee2MQTT needs a restart" })
    .getByRole("button", { name: "To the restart" })
    .click();
  await expect(detail).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Zigbee2MQTT waits for a restart" }),
  ).toBeFocused();
});

test("removing a device asks first, with its options", async ({ page }) => {
  await openCards(page);
  await page.getByRole("button", { name: "Open Pantry sensor (min)" }).click();
  const detail = page.getByRole("dialog", { name: "Pantry sensor (min)" });
  await detail.getByRole("button", { name: "Remove" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Remove Pantry sensor (min)?",
  });
  await expect(dialog).toBeVisible();
  await checkScreen(page, "confirm-zigbee-remove");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
});

test("sounding a siren from a card asks first", async ({ page }) => {
  await openCards(page);
  await page
    .locator('[data-card="zigbee.0x00158d000100000f-siren_min"]')
    .getByRole("button", { name: "Sound" })
    .click();
  const dialog = page.getByRole("alertdialog", {
    name: "Sound Attic siren (min)?",
  });
  await expect(dialog).toBeVisible();
  await checkScreen(page, "confirm-zigbee-siren");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
});

test("motion on a card an alarm tones keeps the scheme's own on colour", async ({
  page,
}) => {
  await openCards(page);
  const card = page.locator(
    '[data-card="zigbee.0x00158d0006d2b8e5-sensor_max"]',
  );
  await card.scrollIntoViewIfNeeded();
  await expect(card).toHaveAttribute("data-tone", "alarm");
  // A reading's glyph sits beside its name, the first of its words; its value's word stays
  // in the foreground, where amber would read under 4.5:1 on light.
  const colourOf = (text: string) =>
    card
      .getByText(text, { exact: true })
      .first()
      .evaluate(
        (element) =>
          getComputedStyle(element.parentElement!.querySelector("svg")!).color,
      );
  const schemeOn = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--on)";
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  expect(await colourOf("Motion")).toBe(schemeOn);
  expect(await colourOf("Smoke")).not.toBe(schemeOn);
});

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
        `[data-card="webcam.camera_${size}"] [data-video="live"][data-method="mjpeg"] img:not([data-poster])`,
      ),
    ).toBeVisible();
  }
  await page.getByRole("button", { name: "Open Camera (min)" }).click();
  const dialog = page.getByRole("dialog", { name: "Camera (min)" });
  await expect(
    dialog.locator(
      '[data-video="live"][data-method="mjpeg"] img:not([data-poster])',
    ),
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
  const detail = page.getByRole("dialog", { name: "Desk lamp (min)" });
  await expect(detail).toBeVisible();
  await expect(page.getByRole("tooltip")).toHaveCount(0);

  // The keyboard comes back onto the detail's first key. A phone's drawer does not take the
  // focus when it opens, so two Tabs from the card used to land on whatever came next on
  // the page; that the page's next card had a tooltip was luck.
  const dimmer = detail.getByRole("button", { name: "Dimmer" });
  await dimmer.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(dimmer).toBeFocused();
  await expect(page.getByRole("tooltip").first()).toHaveText("Dimmer");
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

test("a sounding siren tones its card as an alarm", async ({ page }) => {
  await openCards(page);
  await expect(
    page.locator('[data-card="zigbee.0x00158d000100000d-siren_min"]'),
  ).toHaveAttribute("data-tone", "alarm");
  await expect(
    page.locator('[data-card="zigbee.0x00158d000100000f-siren_min"]'),
  ).not.toHaveAttribute("data-tone");
});
