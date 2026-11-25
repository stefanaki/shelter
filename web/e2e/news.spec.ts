// The news plugin's page and a group's card.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { NOW } from "./admin";
import { checkScreen } from "./checks";
import { openShell } from "./hub";
import { newsSeen } from "./news";

/** Start with both groups shown up to 2 h ago and a World headline opened (`newsSeen`). */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (seen) => localStorage.setItem("shelter.news", seen),
    newsSeen(NOW),
  );
});

/** The images on screen have loaded or failed: a lazy one loads once it is near. */
async function imagesSettled(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.images]
          .filter((i) => i.getBoundingClientRect().top < innerHeight)
          .every((i) => i.complete),
      ),
    )
    .toBe(true);
}

test("the news page: all the groups' headlines, then one group's", async ({
  page,
}) => {
  await openShell(page, "/#/page/news.news", { news: true });
  await expect(
    page.getByRole("banner").getByRole("heading", { name: "News" }),
  ).toBeVisible();
  const news = page.locator('[data-page="news.news"]');
  await expect(news.getByRole("tab", { name: "All" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(news.getByRole("link").first()).toContainText("Harbour reopens");
  for (const link of await news.getByRole("link").all())
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  // The reef's image answers 404: its row keeps the source's initial.
  await expect(
    news.getByRole("link", { name: /coral reefs/ }).locator("img"),
  ).toHaveCount(0);
  await expect(
    news.getByRole("link", { name: /coral reefs/ }).locator("[data-tile]"),
  ).toHaveText("R");
  await expect(
    news.getByRole("link", { name: /Comet visible/ }),
  ).toHaveAttribute("data-read", "true");
  await expect(news.locator("[data-new]")).toHaveCount(2);
  await imagesSettled(page);
  await checkScreen(page, "news");

  await news.getByRole("tab", { name: "Tech" }).click();
  await expect(news.getByRole("link")).toHaveCount(3);
  await imagesSettled(page);
  await checkScreen(page, "news-tech");
});

test("a guest reads the news page", async ({ page }) => {
  await openShell(page, "/#/page/news.news", { news: true, role: "guest" });
  await expect(
    page.getByRole("banner").getByRole("heading", { name: "News" }),
  ).toBeVisible();
  const news = page.locator('[data-page="news.news"]');
  await expect(news.getByRole("tab", { name: "Tech" })).toBeVisible();
  await expect(news.getByRole("link").first()).toContainText("Harbour reopens");
});

test("a group's card on the dashboard", async ({ page }) => {
  await openShell(page, "/#/", { news: true });
  const card = page.locator('[data-card="news.world"]');
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByRole("link").first()).toContainText("Harbour reopens");
  await expect(card.getByText("2 new")).toBeVisible();
  await imagesSettled(page);
  await checkScreen(page, "news-card");
  await expect(card).toHaveScreenshot("news-card-only.png");
});

test("a headline's sheet: the gist, then the article", async ({ page }) => {
  await openShell(page, "/#/page/news.news", { news: true });
  const news = page.locator('[data-page="news.news"]');
  await news.getByRole("link", { name: /Council approves the budget/ }).click();
  const sheet = page.getByRole("dialog");
  await expect(
    sheet.getByRole("heading", { name: /Council approves the budget/ }),
  ).toBeVisible();
  await expect(
    sheet.getByRole("link", { name: "Read the article" }),
  ).toHaveAttribute("rel", "noopener noreferrer");
  // The page behind the sheet is hidden from roles: find the row by its markup.
  await expect(
    news.locator("a[data-read]", { hasText: "Council approves the budget" }),
  ).toHaveCount(1);
  await imagesSettled(page);
  await checkScreen(page, "news-sheet");

  await page.keyboard.press("ArrowRight");
  await expect(
    sheet.getByRole("heading", { name: /Comet visible/ }),
  ).toBeVisible();
});

/** Where `locator` sits once it stops moving (a dialog zooms in, a drawer slides up). */
async function settledBox(locator: Locator): Promise<string> {
  let last = "";
  await expect
    .poll(async () => {
      const box = JSON.stringify(await locator.boundingBox());
      const still = box === last;
      last = box;
      return still;
    })
    .toBe(true);
  return last;
}

test("the sheet keeps its size from article to article; a long summary scrolls under its title", async ({
  page,
}) => {
  await openShell(page, "/#/page/news.news", { news: true });
  await page
    .locator('[data-page="news.news"]')
    .getByRole("link", { name: /Council approves the budget/ })
    .click();
  const sheet = page.getByRole("dialog");
  const heading = sheet.getByRole("heading", {
    name: /Council approves the budget/,
  });
  await expect(heading).toBeVisible();
  const size = await settledBox(sheet);

  const last = sheet.getByText(/The first trams are due to run/);
  await expect(last).not.toBeInViewport();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect(heading).toBeInViewport();
  await expect(
    sheet.getByRole("link", { name: "Read the article" }),
  ).toBeInViewport();

  await page.keyboard.press("ArrowRight");
  await expect(
    sheet.getByRole("heading", { name: /Comet visible/ }),
  ).toBeVisible();
  expect(await settledBox(sheet)).toBe(size);
});
