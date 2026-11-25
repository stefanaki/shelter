// What every screen test checks (docs/ui.md §12): nothing scrolls sideways, nothing but the
// main column scrolls, and the screen matches its baseline.
import { expect, type Locator, type Page } from "@playwright/test";

/** Elements wider than their box: the document, and each card (the frame and the body). */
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
      if (el.closest("[data-media-row]")) continue; // a shelf scrolls sideways on purpose
      const name =
        el.closest<HTMLElement>("[data-card]")?.dataset.card ??
        el.dataset.entity;
      if (el.scrollWidth > el.clientWidth + 1)
        found.push(`${name} ${el.scrollWidth} > ${el.clientWidth}`);
    }
    return found;
  });
}

/** Elements that scroll vertically, other than the main column and its own scroll areas. */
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

export async function checkScreen(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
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

/** `inner` sits in the horizontal middle of `outer`, to the pixel. */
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
