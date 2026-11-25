// The dashboard on phones and desktops: edit mode, adding, moving and resizing cards, and
// where the wheel scrolls.
import { expect, test, type Page } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

const card = (page: Page, entity: string) =>
  page.locator(`[data-card="${entity}"]`);

async function box(page: Page, entity: string) {
  const b = await card(page, entity).boundingBox();
  if (!b) throw new Error(`no card ${entity}`);
  return b;
}

/** A card's place within the grid, whatever the scroll. */
async function place(page: Page, entity: string) {
  const grid = (await page.locator("[data-breakpoint]").boundingBox())!;
  const b = await box(page, entity);
  return { x: b.x - grid.x, y: b.y - grid.y, w: b.width, h: b.height };
}

/** Drag from the centre of `from` by (dx, dy), in small steps as a finger would. */
async function drag(
  page: Page,
  from: { x: number; y: number },
  dx: number,
  dy: number,
) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 12 });
  await page.mouse.up();
}

test("the dashboard and edit mode", async ({ page }) => {
  await openShell(page, "/#/");
  await expect(card(page, "fixture.humidity")).toBeVisible();
  await checkScreen(page, "dashboard");
  await page.getByRole("button", { name: "Edit the dashboard" }).click();
  await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
  await checkScreen(page, "dashboard-edit");
});

test("on the phone, cards are added, moved and resized, and stay after a reload", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "the phone's touch path");
  await openShell(page, "/#/");
  await expect(card(page, "fixture.humidity")).toBeVisible();
  await page.getByRole("button", { name: "Edit the dashboard" }).click();

  // Remove Humidity, then add it back from the catalog Sheet: it goes to the first free spot.
  await page.getByRole("button", { name: "Remove Humidity" }).click();
  await expect(card(page, "fixture.humidity")).toHaveCount(0);
  await page.getByRole("button", { name: "Add cards" }).click();
  await page.getByRole("button", { name: "Add Humidity" }).click();
  await page.keyboard.press("Escape");
  await expect(card(page, "fixture.humidity")).toBeVisible();

  // Move the thermostat above the lamp's card by its header.
  await card(page, "fixture.hall").scrollIntoViewIfNeeded();
  const handle = (await card(page, "fixture.hall")
    .locator("[data-drag-handle]")
    .boundingBox())!;
  const lamp = await box(page, "fixture.desk");
  await drag(
    page,
    { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 },
    0,
    lamp.y - handle.y + 8,
  );
  await expect
    .poll(
      async () =>
        (await box(page, "fixture.hall")).y <
        (await box(page, "fixture.desk")).y,
    )
    .toBe(true);

  // Resize Humidity one row taller by its corner.
  // Centred, so the corner and the drag stay clear of the tab bar.
  await card(page, "fixture.humidity").evaluate((e) =>
    e.scrollIntoView({ block: "center" }),
  );
  const before = await box(page, "fixture.humidity");
  const corner = page
    .locator(".react-grid-item", { has: card(page, "fixture.humidity") })
    .locator(".react-resizable-handle");
  const c = await corner.boundingBox();
  await drag(
    page,
    { x: c!.x + c!.width / 2, y: c!.y + c!.height / 2 },
    0,
    before.height / 2 + 20,
  );
  await expect
    .poll(async () => (await box(page, "fixture.humidity")).height)
    .toBeGreaterThan(before.height + 20);

  await page.getByRole("button", { name: "Done" }).click();
  const layout = await page.evaluate(() =>
    localStorage.getItem("shelter.dashboard"),
  );
  const hall = await place(page, "fixture.hall");
  const humidity = await place(page, "fixture.humidity");

  await page.reload();
  await expect(card(page, "fixture.humidity")).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("shelter.dashboard")),
  ).toBe(layout);
  await expect.poll(() => place(page, "fixture.hall")).toEqual(hall);
  await expect.poll(() => place(page, "fixture.humidity")).toEqual(humidity);
});

test("a card taller than its cell scrolls inside its body, not the page", async ({
  page,
}) => {
  // A lamp with every control, narrow: its effects wrap past the cell.
  const narrow = { entity: "fixture.desk_max", x: 0, y: 0, w: 2, h: 4 };
  const stored = {
    version: 1,
    layouts: { lg: [narrow], md: [narrow], sm: [narrow] },
    known: ["fixture.desk_max"],
  };
  await page.addInitScript(
    (value) => localStorage.setItem("shelter.dashboard", value),
    JSON.stringify(stored),
  );
  await openShell(page, "/#/", { cards: true });
  const body = card(page, "fixture.desk_max").locator(
    '[data-scroll="card"] [data-radix-scroll-area-viewport]',
  );
  // Polled: the grid lays the card out again once it has measured its column.
  await expect
    .poll(() => body.evaluate((e) => e.scrollHeight - e.clientHeight))
    .toBeGreaterThan(0);
  const main = page.locator(
    '[data-scroll="main"] > [data-radix-scroll-area-viewport]',
  );
  const mainBefore = await main.evaluate((e) => e.scrollTop);
  await body.hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => body.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  expect(await main.evaluate((e) => e.scrollTop)).toBe(mainBefore);
});

test("in edit mode the header drags the card, and no grip is drawn", async ({
  page,
}) => {
  await openShell(page, "/#/");
  await page.getByRole("button", { name: "Edit the dashboard" }).click();
  const header = card(page, "fixture.temperature").locator(
    "[data-drag-handle]",
  );
  await expect(header).toContainText("Temperature");
  // The entity's icon is the only glyph outside the header's buttons.
  await expect(header.locator(":scope > svg")).toHaveCount(1);
});

test("the wheel over a card that has nothing to scroll scrolls the page", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "phone",
    "only the phone's dashboard is taller than the screen",
  );
  await openShell(page, "/#/");
  const main = page.locator(
    '[data-scroll="main"] > [data-radix-scroll-area-viewport]',
  );
  await expect(card(page, "fixture.temperature")).toBeVisible();
  await card(page, "fixture.temperature").hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => main.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
});
