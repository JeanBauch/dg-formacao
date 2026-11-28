import type { Page } from "@playwright/test";
import { baseUrl } from "./support/environment";
import { holderState } from "./support/holder-state";
import { expect, test } from "./support/test";

// Seam 5, against the production server: the backoffice's home (/backoffice),
// for whoever is not staff. A visitor with no session cookie is taken to the
// sign-in at the edge, and the seed's holder, signed in once by the setup, gets
// the page an unknown address shows (A4.7). The staff's own way in, with its
// new sign-in past 12 hours, is seen end to end by #24.

// The navigation's own answer is the sign-in page: the edge redirected it
// before any page rendered.
test("a visitor who asks for the backoffice is taken to the sign-in at the edge, which keeps the path (A4.7)", async ({
  page,
}) => {
  const response = await page.goto("/backoffice");

  expect(response?.url()).toBe(`${baseUrl}/entrar?retorno=/backoffice`);
  await expect(page).toHaveURL(`${baseUrl}/entrar?retorno=/backoffice`);
});

// What a page shows once loaded: its title, its headings, and the robots meta
// tag that keeps it out of the search index.
async function shownBy(page: Page) {
  await expect(page.getByRole("heading").first()).toBeVisible();
  return {
    title: await page.title(),
    headings: await page.getByRole("heading").allInnerTexts(),
    robots: await page
      .locator('meta[name="robots"]')
      .evaluateAll((metas) =>
        metas.map((meta) => meta.getAttribute("content")),
      ),
  };
}

test.describe("signed in as a holder", () => {
  test.use({ storageState: holderState });

  // The backoffice must not seem to exist to an account with no staff role:
  // its address shows what an address the app does not have shows.
  test("a holder who opens the backoffice gets the page an unknown address shows (A4.7)", async ({
    page,
  }) => {
    await page.goto("/pagina-que-nao-existe");
    const unknownAddress = await shownBy(page);

    await page.goto("/backoffice");

    await expect(page).toHaveURL(`${baseUrl}/backoffice`);
    const backoffice = await shownBy(page);
    expect(backoffice.title).toBe(unknownAddress.title);
    expect(backoffice.headings).toEqual(unknownAddress.headings);
    expect(backoffice.robots).toContain("noindex");
    await expect(page.getByText("Backoffice")).toHaveCount(0);
  });
});
