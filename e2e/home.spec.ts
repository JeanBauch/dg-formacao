import { stat } from "node:fs/promises";
import { expectNoAxeViolations } from "./support/axe";
import { captureScreen } from "./support/captures";
import { expectReflowAt320 } from "./support/reflow";
import {
  expectLabelsAndVisibleFocus,
  thirdPartyRequestsOf,
} from "./support/screen";
import { expect, test, threeEngines } from "./support/test";

// Seam 5, against the production server: the provisional home (C3.7), in the
// day's tone, between the night's header and footer. What its text holds is
// the component test's (src/app/(site)/(public)/page.test.tsx).

test("the home page renders its title, its phrase and the links to Quem Somos and Nossa Fé (C3.7)", async ({
  page,
}) => {
  await page.goto("/");

  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(
    "DG Formação",
  );
  await expect(main.getByRole("link", { name: "Quem Somos" })).toHaveAttribute(
    "href",
    "/quem-somos",
  );
  await expect(main.getByRole("link", { name: "Nossa Fé" })).toHaveAttribute(
    "href",
    "/nossa-fe",
  );
});

// TOKENS.md, Checked pairs: the first link of the page's body is the primary
// button, D8, primary-foreground on primary.
test("the home page's first call to action is white on the theme's primary", async ({
  page,
}) => {
  await page.goto("/");

  const painted = await page
    .getByRole("main")
    .getByRole("link", { name: "Quem Somos" })
    .evaluate((element) => {
      const { backgroundColor, color } = getComputedStyle(element);
      return { backgroundColor, color };
    });

  expect(painted).toEqual({
    backgroundColor: "rgb(220, 38, 38)",
    color: "rgb(255, 255, 255)",
  });
});

test("the home page's body is day, between a night header and a night footer (C3.14)", async ({
  page,
}) => {
  await page.goto("/");

  const tones = await page.evaluate(() => {
    const colors = (selector: string) => {
      const { backgroundColor, color } = getComputedStyle(
        document.querySelector(selector)!,
      );
      return { backgroundColor, color };
    };
    return {
      header: colors("header"),
      body: colors("body"),
      footer: colors("footer"),
    };
  });

  expect(tones.header.backgroundColor).toBe("rgb(11, 17, 30)");
  expect(tones.footer.backgroundColor).toBe("rgb(11, 17, 30)");
  expect(tones.body.backgroundColor).toBe("rgb(255, 255, 255)");
});

test(
  "the home page does not scroll sideways at 320px (C1.6)",
  threeEngines,
  async ({ page }) => {
    await page.goto("/");

    await expectReflowAt320(page);
  },
);

test("the home page has a visible focus on each link, and loads nothing from third parties (C3.7, C1.5)", async ({
  page,
}) => {
  const thirdParties = thirdPartyRequestsOf(page);
  await page.goto("/");

  await expectLabelsAndVisibleFocus(page);
  await page.waitForLoadState("networkidle");
  expect(thirdParties).toEqual([]);
});

test("the home page has no axe violation, and its captures at 320px, 768px and 1280px, and with the menu open at 320px, are left for the run (C1.5, C3.19)", async ({
  page,
}) => {
  await page.goto("/");

  // The captures come first, so a screen that fails the axe still leaves its
  // pictures for the run (C1.10).
  const captures: string[] = [];
  for (const width of [1280, 768, 320]) {
    await page.setViewportSize({ width, height: 720 });
    captures.push(await captureScreen(page, "inicio"));
  }
  await page.getByRole("button", { name: "Abrir menu" }).click();
  await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
  // The picture and the axe both read the menu once its opening has ended: its
  // colors, and its place, are those of its last frame.
  await page.evaluate(() =>
    Promise.all(
      document.getAnimations().map((animation) => animation.finished),
    ),
  );
  captures.push(await captureScreen(page, "inicio-menu-aberto"));
  // The menu is open: the axe reads the page as it is, the dialog included.
  await expectNoAxeViolations(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectNoAxeViolations(page);

  expect(
    captures.map((path) => path.replaceAll("\\", "/")),
    "the files of the captures",
  ).toEqual([
    "captures/inicio-1280px.png",
    "captures/inicio-768px.png",
    "captures/inicio-320px.png",
    "captures/inicio-menu-aberto-320px.png",
  ]);
  for (const path of captures) {
    expect((await stat(path)).size, path).toBeGreaterThan(0);
  }
});
