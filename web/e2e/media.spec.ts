// The SDK's media parts that no plugin page shows yet (slices 43c–43d), on the gallery page.
import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

const PAGE = "/#/page/gallery.media";

test("the media toolbar: sections, search and player, at the top while the page scrolls", async ({ page }, info) => {
  await openShell(page, `${PAGE}/shows`, { gallery: true });
  const sections = page.getByRole("navigation", { name: "Sections" });
  await expect(page.getByRole("heading", { name: "Aguirre, the Wrath of God" })).toBeVisible();
  // The phone folds the sections that do not fit into a menu, which names the current one.
  if (info.project.name === "phone") await expect(sections.getByRole("button", { name: "Shows" })).toHaveAttribute("aria-current", "page");
  else await expect(sections.getByRole("link", { name: "Shows" })).toHaveAttribute("aria-current", "page");
  // The main column clips sideways, so the document's check does not see the bar.
  expect(await sections.evaluate((nav) => nav.scrollWidth - nav.clientWidth)).toBeLessThanOrEqual(0);
  await checkScreen(page, "media-toolbar");

  const main = page.locator("[data-scroll='main'] [data-radix-scroll-area-viewport]");
  const top = (await sections.boundingBox())!.y;
  await main.evaluate((el) => el.scrollTo(0, 600));
  await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect.poll(async () => Math.abs((await sections.boundingBox())!.y - top)).toBeLessThanOrEqual(1);
  await checkScreen(page, "media-toolbar-scrolled");
});

test("below md, the search opens across the toolbar", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the phone's search is a button");
  await openShell(page, PAGE, { gallery: true });
  await page.getByRole("button", { name: "Search this page" }).click();
  await expect(page.getByRole("searchbox", { name: "Search films and shows" })).toBeFocused();
  await checkScreen(page, "media-toolbar-search");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
});
