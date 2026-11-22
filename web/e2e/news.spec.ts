// The news plugin's page and a group's card (slice 39b).
import { expect, type Page, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell } from "./hub";

/** The images on screen have loaded or failed: a lazy one loads once it is near. */
async function imagesSettled(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => [...document.images].filter((i) => i.getBoundingClientRect().top < innerHeight).every((i) => i.complete)))
    .toBe(true);
}

test("the news page: all the groups' headlines, then one group's", async ({ page }) => {
  await openShell(page, "/#/page/news.news", { news: true });
  const news = page.locator('[data-page="news.news"]');
  await expect(news.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
  await expect(news.getByRole("link").first()).toContainText("Harbour reopens");
  for (const link of await news.getByRole("link").all()) await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  // The reef's image answers 404: its row stays, with no picture.
  await expect(news.getByRole("link", { name: /coral reefs/ }).locator("img")).toHaveCount(0);
  await imagesSettled(page);
  await checkScreen(page, "news");

  await news.getByRole("tab", { name: "Tech" }).click();
  await expect(news.getByRole("link")).toHaveCount(3);
  await imagesSettled(page);
  await checkScreen(page, "news-tech");
});

test("a group's card on the dashboard", async ({ page }) => {
  await openShell(page, "/#/", { news: true });
  const card = page.locator('[data-card="news.world"]');
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByRole("link").first()).toContainText("Harbour reopens");
  await imagesSettled(page);
  await checkScreen(page, "news-card");
  await expect(card).toHaveScreenshot("news-card-only.png");
});
