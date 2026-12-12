import { expect, type Locator, type Page } from "@playwright/test";

async function sidewaysOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth)
      found.push(`document ${root.scrollWidth} > ${root.clientWidth}`);
    // A frame's body is a scroll area that clips sideways, so its viewport is what to measure.
    const cards =
      "[data-card] [data-radix-scroll-area-viewport], [data-entity]";
    for (const el of document.querySelectorAll<HTMLElement>(cards)) {
      if (el.closest("[data-media-shelf]")) continue; // a shelf scrolls sideways on purpose
      const name =
        el.closest<HTMLElement>("[data-card]")?.dataset.card ??
        el.dataset.entity;
      if (el.scrollWidth > el.clientWidth + 1)
        found.push(`${name} ${el.scrollWidth} > ${el.clientWidth}`);
    }
    return found;
  });
}

async function strayScrollbars(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      if (el.closest("[data-scroll], [data-radix-scroll-area-viewport]"))
        continue;
      const style = getComputedStyle(el);
      const scrolls =
        style.overflowY === "auto" || style.overflowY === "scroll";
      if (scrolls && el.scrollHeight > el.clientHeight + 1)
        found.push(`${el.tagName.toLowerCase()}.${el.className}`.slice(0, 120));
    }
    const root = document.scrollingElement!;
    if (root.scrollHeight > root.clientHeight + 1) found.push("document");
    return found;
  });
}

/** The widths of `Page` (U25), in CSS px at the root's 16 px: `full` has none. */
const PAGE_WIDTH_PX: Record<string, number> = { prose: 672, content: 1280 };

async function widePages(page: Page): Promise<string[]> {
  return page.evaluate((limits) => {
    const found: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(
      "[data-page-width]",
    )) {
      const width = el.dataset.pageWidth ?? "";
      const limit = limits[width];
      if (width !== "full" && limit === undefined)
        found.push(`a page of unknown width "${width}"`);
      const box = el.getBoundingClientRect().width;
      if (limit !== undefined && box > limit + 0.5)
        found.push(`a ${width} page ${box}px > ${limit}px`);
    }
    return found;
  }, PAGE_WIDTH_PX);
}

export async function checkScreen(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() => widePages(page), { message: "a page wider than its width" })
    .toEqual([]);
  // Polled: the dashboard measures its column once mounted, then lays out again.
  await expect
    .poll(() => sidewaysOverflow(page), { message: "sideways overflow" })
    .toEqual([]);
  await expect
    .poll(() => strayScrollbars(page), {
      message: "scrollbars outside the main column",
    })
    .toEqual([]);
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: false });
}

export async function expectCentred(
  inner: Locator,
  outer: Locator,
): Promise<void> {
  const middle = async (l: Locator) => {
    const box = (await l.boundingBox())!;
    return box.x + box.width / 2;
  };
  await expect
    .poll(async () => Math.abs((await middle(inner)) - (await middle(outer))), {
      message: "off centre",
    })
    .toBeLessThanOrEqual(1);
}
