import type { Page } from "@playwright/test";
import { expect } from "./test";

// What C1.6 asks of every screen (WCAG 1.4.10): in a window 320 px wide, which
// is a 1280 px window at 400% of zoom, the page does not scroll sideways, so
// the width it scrolls equals the width it shows. The test calls it with its
// page loaded, and the window it had comes back after.
export async function expectReflowAt320(page: Page) {
  const previous = page.viewportSize();
  await page.setViewportSize({ width: 320, height: previous?.height ?? 720 });
  try {
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(
      scrollWidth,
      `the page scrolls sideways at a width of 320px: ${scrollWidth}px of content in ${clientWidth}px`,
    ).toBe(clientWidth);
  } finally {
    if (previous) await page.setViewportSize(previous);
  }
}
