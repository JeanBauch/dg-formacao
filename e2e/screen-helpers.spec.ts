import { expectNoAxeViolations } from "./support/axe";
import { expectReflowAt320 } from "./support/reflow";
import { expect, test, threeEngines } from "./support/test";

// Seam 5 (C1.5 and C1.6): the helpers every screen's test calls prove
// themselves on pages the test builds, not on a screen of the app: a helper
// that cannot fail proves nothing about a screen. The axe's proofs run on
// Chromium only; the reflow's are marked for the three engines, as the reflow
// test of each screen is (C1.7).

// A page that keeps what axe asks of a document at the A and AA levels of WCAG
// 2.0 and 2.1: a language, a title and a landmark.
function pageWith(content: string) {
  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8">
    <title>Pagina de prova</title>
    <style>body { margin: 0; }</style>
  </head>
  <body><main>${content}</main></body>
</html>`;
}

test.describe("the axe helper (C1.5)", () => {
  test("a page with text of low contrast fails, naming the rule and the element", async ({
    page,
  }) => {
    await page.setContent(
      pageWith(
        '<p id="pale" style="color: #cccccc; background: #ffffff">Texto quase invisivel</p>',
      ),
    );

    const failure = await expectNoAxeViolations(page).then(
      () => undefined,
      (error: unknown) => String(error),
    );

    expect(failure).toContain("color-contrast");
    expect(failure).toContain('id="pale"');
  });

  test("a page whose text has a good contrast passes", async ({ page }) => {
    await page.setContent(
      pageWith(
        '<p style="color: #000000; background: #ffffff">Texto legivel</p>',
      ),
    );

    await expectNoAxeViolations(page);
  });
});

test.describe("the reflow helper (C1.6)", () => {
  test(
    "a page with an element 600px wide fails at 320px, and the window is restored",
    threeEngines,
    async ({ page }) => {
      await page.setContent(
        pageWith('<div style="width: 600px; height: 20px"></div>'),
      );
      const before = page.viewportSize();

      await expect(expectReflowAt320(page)).rejects.toThrow(
        /scrolls sideways at a width of 320px: 600px of content in 320px/,
      );

      expect(page.viewportSize()).toEqual(before);
    },
  );

  test(
    "a page with no wide element passes at 320px, and the window is restored",
    threeEngines,
    async ({ page }) => {
      await page.setContent(
        pageWith('<div style="max-width: 100%; height: 20px"></div>'),
      );
      const before = page.viewportSize();

      await expectReflowAt320(page);

      expect(page.viewportSize()).toEqual(before);
    },
  );

  // A context of its own, with no scale, since the project's desktop device
  // sets one, which a page with no viewport refuses. It is apart from the
  // common test's watch over the policy's violations (C5.6): the page's
  // content is set with setContent, so there is no HTTP response and no policy.
  test("a page with no viewport of its own is refused, rather than given a window the helper cannot restore", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: null,
      deviceScaleFactor: undefined,
    });
    try {
      const page = await context.newPage();
      await page.setContent(
        pageWith('<div style="max-width: 100%; height: 20px"></div>'),
      );

      await expect(expectReflowAt320(page)).rejects.toThrow(
        "The reflow needs a page with a viewport of its own.",
      );

      expect(page.viewportSize()).toBeNull();
    } finally {
      await context.close();
    }
  });
});
