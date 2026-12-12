import { expect, test } from "@playwright/test";
import { checkScreen } from "./checks";
import { openShell, type SentCall } from "./hub";

const PAGE = "/#/page/spotify.music";
const ALBUM = "spotify.library:spotify:album:a0";

test("home: the toolbar, the shelves and the player things play on", async ({
  page,
}) => {
  await openShell(page, PAGE, { spotify: true });
  await expect(
    page.getByRole("heading", { name: "Saved albums" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Sections" })
      .getByRole("link", { name: "Home" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("button", { name: /^Desk speakers/ }),
  ).toBeVisible();
  await checkScreen(page, "spotify-home");
});

test("the library: a chip for each folder with its total, each a list that pages", async ({
  page,
}) => {
  await openShell(page, `${PAGE}/library`, { spotify: true });
  await expect(page.getByRole("radio", { name: "Playlists 18" })).toBeVisible();
  await expect(
    page.getByRole("radio", { name: "Liked songs 10" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Late night/ }).first(),
  ).toBeVisible();
  await checkScreen(page, "spotify-library");
  await page.getByRole("radio", { name: "Liked songs 10" }).click();
  await page
    .locator("[data-scroll='main'] [data-radix-scroll-area-viewport]")
    .evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(page.getByText("10 of 10")).toBeVisible();
  await expect(page).toHaveURL(/library\/liked$/);
});

test("an album under its artist: its tracks, the one playing marked, and Back to the artist", async ({
  page,
}) => {
  await openShell(page, `${PAGE}/item/${encodeURIComponent(ALBUM)}`, {
    spotify: true,
  });
  await expect(
    page.getByRole("heading", { name: "Kind of Blue" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Where you are" })
      .getByRole("link", { name: "Miles Davis" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Shuffle play" }),
  ).toBeVisible();
  await expect(page.locator('tr[aria-current="true"]')).toContainText(
    "So What",
  );
  await checkScreen(page, "spotify-album");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("heading", { name: "Popular" })).toBeVisible();
});

test("an artist: popular tracks and albums", async ({ page }) => {
  await openShell(
    page,
    `${PAGE}/item/${encodeURIComponent("spotify.library:spotify:artist:r0")}`,
    { spotify: true },
  );
  await expect(page.getByRole("heading", { name: "Popular" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Albums", exact: true }),
  ).toBeVisible();
  await checkScreen(page, "spotify-artist");
});

test("search: hits as the person types, then a top result, songs and a shelf of each kind", async ({
  page,
}, info) => {
  await openShell(page, PAGE, { spotify: true });
  await expect(
    page.getByRole("navigation", { name: "Sections" }),
  ).toBeVisible();
  if (info.project.name === "phone")
    await page.getByRole("button", { name: "Search this page" }).click();
  const field = page.getByRole("combobox", { name: "Search Spotify" });
  await field.click();
  await field.pressSequentially("miles");
  await expect(page.getByRole("option", { name: /^So What/ })).toBeVisible();
  await field.press("Enter");

  await expect(
    page.getByRole("heading", { name: "Results for “miles”" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Top result" })).toBeVisible();
  await checkScreen(page, "spotify-search");
  await page.getByRole("radio", { name: "Albums" }).click();
  await expect(
    page.getByRole("button", { name: /^A Love Supreme/ }),
  ).toBeVisible();
  await expect(page.getByText("4 of 4")).toBeVisible();
  await checkScreen(page, "spotify-search-albums");
});

test("a shelf seen whole, a page at a time", async ({ page }) => {
  await openShell(
    page,
    `${PAGE}/browse/${encodeURIComponent("spotify.library:folder:playlists")}`,
    { spotify: true },
  );
  await expect(
    page.getByRole("heading", { name: "Your playlists" }),
  ).toBeVisible();
  // The next page comes as the list's end comes within a screen.
  await page
    .locator("[data-scroll='main'] [data-radix-scroll-area-viewport]")
    .evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(
    page.getByRole("button", { name: /^Road trip 2/ }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  await expect(page.getByText("18 of 18")).toBeVisible();
  // At the end of the whole list, which grew under the first scroll.
  await page
    .locator("[data-scroll='main'] [data-radix-scroll-area-viewport]")
    .evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await checkScreen(page, "spotify-browse");
});

test("the queue: what plays and what plays next", async ({ page }) => {
  await openShell(page, `${PAGE}/queue`, { spotify: true });
  await expect(page.getByRole("heading", { name: "Next up" })).toBeVisible();
  await checkScreen(page, "spotify-queue");
});

test("the picker plays on a device that plays nothing; an old devices link opens Home", async ({
  page,
}) => {
  await openShell(page, `${PAGE}/devices`, { spotify: true });
  await expect(
    page.getByRole("heading", { name: "Saved albums" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Desk speakers/ }).click();
  await expect(page.getByRole("button", { name: "Play here" })).toBeVisible();
});

test("the library's card on the dashboard opens the page", async ({ page }) => {
  await openShell(page, "/#/", { spotify: true });
  const card = page.locator('[data-card="spotify.library"]');
  await card.scrollIntoViewIfNeeded();
  await expect(
    card.getByRole("heading", { name: "Recently played" }),
  ).toBeVisible();
  await checkScreen(page, "spotify-card");
  await expect(card).toHaveScreenshot("spotify-card-only.png");
  await card.getByRole("button", { name: "See all" }).click();
  await expect(page).toHaveURL(/#\/page\/spotify\.music$/);
  await expect(
    page.getByRole("heading", { name: "Saved albums" }),
  ).toBeVisible();
});

test("the library's detail: its shelves scroll sideways inside the dialog", async ({
  page,
}) => {
  await openShell(page, "/#/", { spotify: true });
  await page.getByRole("button", { name: "Open Spotify" }).click();
  const dialog = page.getByRole("dialog", { name: "Spotify" });
  await expect(dialog.getByText("Recently played")).toBeVisible();
  // Every scroll region, the body's and the shelves', fits the dialog's width.
  const regions = await dialog.evaluate((d) => {
    const right = d.getBoundingClientRect().right;
    const all = [
      ...d.querySelectorAll(
        "[data-radix-scroll-area-viewport], [data-media-shelf]",
      ),
    ];
    return {
      shelves: all.filter((v) => v.matches("[data-media-shelf]")).length,
      wider: all.filter((v) => v.getBoundingClientRect().right > right + 0.5)
        .length,
    };
  });
  expect(regions.shelves).toBeGreaterThan(0);
  expect(regions.wider).toBe(0);
  await checkScreen(page, "spotify-detail");
});

test("a tile plays on hover with a pointer; the shelf has no scrollbar over its titles", async ({
  page,
}, info) => {
  const calls: SentCall[] = [];
  await openShell(page, PAGE, { spotify: true, calls });
  const tile = page.getByRole("button", { name: /^Kind of Blue/ });
  await tile.hover();
  const play = page.getByRole("button", { name: "Play Kind of Blue" });
  // Nothing draws over the tiles' titles: the shelf shows no scrollbar.
  const shelf = page.locator("[data-media-shelf]", { has: tile });
  expect(
    await shelf.evaluate((el) => getComputedStyle(el).scrollbarWidth),
  ).toBe("none");
  if (info.project.name === "phone") {
    await expect(play).toBeHidden();
    return;
  }
  await expect(play).toBeVisible();
  await checkScreen(page, "spotify-tile-play");
  await play.click();
  await expect
    .poll(() => calls.filter((c) => c.op === "media.player.play"))
    .toEqual([
      {
        target: "spotify.pc",
        op: "media.player.play",
        args: { item: "spotify.library:spotify:album:a0" },
      },
    ]);
});
