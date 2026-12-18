import {
  expectLabelsAndVisibleFocus,
  thirdPartyRequestsOf,
} from "./support/screen";
import { expect, test } from "./support/test";

test("the home page renders", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("the home page has a visible focus on each link, and loads nothing from third parties", async ({
  page,
}) => {
  const thirdParties = thirdPartyRequestsOf(page);
  await page.goto("/");

  await expectLabelsAndVisibleFocus(page);
  await page.waitForLoadState("networkidle");
  expect(thirdParties).toEqual([]);
});

// TOKENS.md, Checked pairs: the first call to action is D8, primary-foreground
// on primary.
test("the home page's first call to action is white on the theme's primary", async ({
  page,
}) => {
  await page.goto("/");

  const painted = await page
    .getByRole("link", { name: "Deploy Now" })
    .evaluate((element) => {
      const { backgroundColor, color } = getComputedStyle(element);
      return { backgroundColor, color };
    });

  expect(painted).toEqual({
    backgroundColor: "rgb(220, 38, 38)",
    color: "rgb(255, 255, 255)",
  });
});
