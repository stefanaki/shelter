// `@shelter/media`'s parts in a plugin UI that imports them from the shell, on the gallery's
// page, and its card of a player whose own type has none.
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

const PAGE = "/#/page/gallery.media";

test("the media toolbar: sections, search and player, at the top while the page scrolls", async ({
  page,
}, info) => {
  await openShell(page, `${PAGE}/shows`, { gallery: true });
  const sections = page.getByRole("navigation", { name: "Sections" });
  await expect(
    page.getByRole("heading", { name: "Aguirre, the Wrath of God" }),
  ).toBeVisible();
  // The phone folds the sections that do not fit into a menu, which names the current one.
  if (info.project.name === "phone")
    await expect(
      sections.getByRole("button", { name: "Shows" }),
    ).toHaveAttribute("aria-current", "page");
  else
    await expect(sections.getByRole("link", { name: "Shows" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  // The main column clips sideways, so the document's check does not see the bar.
  expect(
    await sections.evaluate((nav) => nav.scrollWidth - nav.clientWidth),
  ).toBeLessThanOrEqual(0);
  await checkScreen(page, "media-toolbar");

  const main = page.locator(
    "[data-scroll='main'] [data-radix-scroll-area-viewport]",
  );
  const top = (await sections.boundingBox())!.y;
  await main.evaluate((el) => el.scrollTo(0, 600));
  await expect
    .poll(() => main.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  await expect
    .poll(async () => Math.abs((await sections.boundingBox())!.y - top))
    .toBeLessThanOrEqual(1);
  await checkScreen(page, "media-toolbar-scrolled");
});

test("below md, the search opens across the toolbar", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "the phone's search is a button");
  await openShell(page, PAGE, { gallery: true });
  await page.getByRole("button", { name: "Search this page" }).click();
  await expect(
    page.getByRole("combobox", { name: "Search films and shows" }),
  ).toBeFocused();
  await checkScreen(page, "media-toolbar-search");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("navigation", { name: "Sections" }),
  ).toBeVisible();
});

test("the search's hits pop over the page as the person types", async ({
  page,
}, info) => {
  await openShell(page, PAGE, { gallery: true });
  await expect(
    page.getByRole("navigation", { name: "Sections" }),
  ).toBeVisible();
  if (info.project.name === "phone")
    await page.getByRole("button", { name: "Search this page" }).click();
  else await page.keyboard.press("/");
  const field = page.getByRole("combobox", { name: "Search films and shows" });
  await expect(field).toBeFocused();
  await field.pressSequentially("st");
  await expect(page.getByRole("option", { name: /Stalker/ })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "See all results for “st”" }),
  ).toBeVisible();
  await checkScreen(page, "media-search-hits");
});

test("a grid fills its rows, and counts what it shows", async ({ page }) => {
  await openShell(page, `${PAGE}/grid`, { gallery: true });
  await expect(page.getByText("14 of 1,432")).toBeVisible();
  await expect(page.getByRole("button", { name: "Load more" })).toBeVisible();
  // The first row's last tile ends where the grid does: no ragged gap.
  const ends = await page
    .locator("[aria-busy]")
    .first()
    .evaluate((grid) => {
      const tiles = [...grid.children].map((t) => t.getBoundingClientRect());
      const row = tiles.filter((t) => Math.abs(t.top - tiles[0]!.top) < 1);
      return {
        grid: grid.getBoundingClientRect().right,
        tile: row.at(-1)!.right,
        columns: row.length,
      };
    });
  expect(ends.columns).toBeGreaterThan(2);
  expect(Math.abs(ends.grid - ends.tile)).toBeLessThanOrEqual(1);
  await checkScreen(page, "media-grid");
});

test("a grid on its way: skeletons fill the last row and one more", async ({
  page,
}) => {
  await openShell(page, `${PAGE}/loading`, { gallery: true });
  await expect(page.locator("[aria-busy='true']")).toBeVisible();
  await checkScreen(page, "media-grid-loading");
});

test("the player picker: a popover from md, a drawer below it", async ({
  page,
}) => {
  await openShell(page, PAGE, { gallery: true });
  await page.getByRole("button", { name: /^Desk speakers/ }).click();
  await expect(
    page.getByRole("radio", { name: "Desk speakers" }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("button", { name: "Play here" })).toHaveCount(2);
  await checkScreen(page, "media-player-picker");
});

test("a player with no card of its own type gets @shelter/media's, its art through the media connection", async ({
  page,
}) => {
  await openShell(page, "/#/", { gallery: true });
  const card = page.locator('[data-card="gallery.desk"]');
  await expect(card).toContainText("So What");
  await expect(card.locator("img").first()).toHaveAttribute(
    "src",
    /^\/c\/media\/image\/gallery\.library\/t0\/Primary\/0\?w=\d+$/,
  );
  await card.scrollIntoViewIfNeeded();
  await expect(card).toHaveScreenshot("card-media-player.png");
});
