import type { Page } from "@playwright/test";
import { baseUrl } from "./support/environment";
import { holderState } from "./support/holder-state";
import { expect, test } from "./support/test";

// Seam 5, against the production server: the backoffice's home (/backoffice),
// for whoever is not staff. A visitor with no session cookie is taken to the
// sign-in at the edge, and the seed's holder, signed in once by the setup, gets
// the page an unknown address shows (A4.7). The staff's own way in is in
// staff-invite.spec.ts, and its new sign-in past 12 hours in
// staff-reauth.spec.ts.

// The edge's own answer, which the browser has not followed yet: the proxy
// checks the cookie before any page starts its answer, so its redirect is a
// real one, with its status.
test("a visitor who asks for the backoffice gets the edge's redirect to the sign-in, which keeps the path (A4.7)", async ({
  request,
}) => {
  const response = await request.get("/backoffice", { maxRedirects: 0 });

  expect(response.status()).toBe(307);
  expect(response.headers().location).toBe("/entrar?retorno=/backoffice");
});

// What a page shows once loaded: the text of every title its document holds,
// each once and sorted, its headings, its header and its footer, and the robots meta tag that keeps it out
// of the search index. The tab's title is left out on purpose: it is only that
// of the first title element in the document. Both pages hold the root layout's
// title and the not-found page's, and React, as it hydrates a page, can take
// one out before putting it back, or add a copy. So which one ends up first
// varies from run to run, and the two pages can settle on different tab titles.
async function shownBy(page: Page) {
  await expect(page.getByRole("heading").first()).toBeVisible();
  return {
    titles: await page
      .locator("title")
      .evaluateAll((titles) =>
        Array.from(new Set(titles.map((title) => title.textContent))).sort(),
      ),
    headings: await page.getByRole("heading").allInnerTexts(),
    // The header and the footer are the site's own, the same components on
    // both pages (C4.2), and each is there once: a second header would be the
    // mark of a layout that the not-found page was mounted inside.
    banners: await page.getByRole("banner").allInnerTexts(),
    footers: await page.getByRole("contentinfo").allInnerTexts(),
    robots: await page
      .locator('meta[name="robots"]')
      .evaluateAll((metas) =>
        metas.map((meta) => meta.getAttribute("content")),
      ),
  };
}

// The words of the backoffice, in lower case: its title (Backoffice,
// GLOSSARY.md), the staff roles as the code and the screens name them (Papel),
// the staff itself (Conta de equipe) and the invite (Convite).
const backofficeWords = [
  "backoffice",
  "admin",
  "instructor",
  "instrutor",
  "equipe",
  "convite",
  "convidar",
];

// The backoffice's home, and its invite screen.
const backofficePaths = ["/backoffice", "/backoffice/equipe/convite"];

// The answer, without the segments of the path asked for: the payload names
// each one as a string of its own, its quotes escaped in the page.
function withoutTheSegmentsOf(path: string, body: string) {
  return path
    .split("/")
    .filter(Boolean)
    .reduce((rest, segment) => rest.replaceAll(`\\"${segment}\\"`, ""), body);
}

test.describe("signed in as a holder", () => {
  test.use({ storageState: holderState });

  // The backoffice must not seem to exist to an account with no staff role:
  // the address of its home, or of its invite screen, shows what an address
  // the app does not have shows. The two pages stay open side by side, and the
  // comparison is retried until both have settled: a title the backoffice held
  // and the unknown address did not, a staff one for instance, keeps them
  // apart, and the test fails.
  for (const path of backofficePaths) {
    test(`a holder who opens ${path} gets the page an unknown address shows (A4.7)`, async ({
      context,
      page,
    }) => {
      const unknownAddressPage = await context.newPage();
      await unknownAddressPage.goto("/pagina-que-nao-existe");

      await page.goto(path);

      await expect(page).toHaveURL(`${baseUrl}${path}`);
      await expect(async () => {
        const unknownAddress = await shownBy(unknownAddressPage);
        const backoffice = await shownBy(page);
        expect(backoffice.titles).toEqual(unknownAddress.titles);
        expect(backoffice.headings).toEqual(unknownAddress.headings);
        expect(backoffice.banners).toHaveLength(1);
        expect(backoffice.footers).toHaveLength(1);
        expect(backoffice.banners).toEqual(unknownAddress.banners);
        expect(backoffice.footers).toEqual(unknownAddress.footers);
        expect(backoffice.robots).toContain("noindex");
      }).toPass();
      await expect(page.getByText("Backoffice")).toHaveCount(0);
      await expect(page.getByText("Convidar")).toHaveCount(0);
    });
  }

  // The answer as the server sends it, before any script runs: the static
  // shell the response starts with, then the page's payload streamed in it
  // (RSC). The status stays the shell's 200, as the gate refuses after the
  // answer has started. The path the holder typed comes back in the payload,
  // as the segments of the route: that is the address asked for, not the
  // backoffice's, so the words are looked for in the rest.
  for (const path of backofficePaths) {
    test(`a holder's answer for ${path}, as the server sends it, is 200 with noindex and holds no word of the backoffice nor a link into it (A4.7)`, async ({
      page,
    }) => {
      const response = await page.request.get(path, { maxRedirects: 0 });
      const body = await response.text();
      const rest = withoutTheSegmentsOf(path, body).toLowerCase();

      expect(response.status()).toBe(200);
      expect(body).toContain('<meta name="robots" content="noindex');
      for (const word of backofficeWords) expect(rest).not.toContain(word);
      expect(body).not.toMatch(/href\W+\/backoffice/);
    });
  }
});
