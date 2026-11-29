import type { Page } from "@playwright/test";
import { baseUrl } from "./support/environment";
import { holderState } from "./support/holder-state";
import { expect, test } from "./support/test";

// Seam 5, against the production server: the backoffice's home (/backoffice),
// for whoever is not staff. A visitor with no session cookie is taken to the
// sign-in at the edge, and the seed's holder, signed in once by the setup, gets
// the page an unknown address shows (A4.7). The staff's own way in, with its
// new sign-in past 12 hours, is seen end to end by #24.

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

// What a page shows once loaded: the title its tab shows, the text of every
// title its document holds, each once and sorted, its headings, and the
// robots meta tag that keeps it out of the search index. React puts a page's
// titles in the head as it renders it, and as it hydrates the page it can take
// one out before putting it back, or add a copy: the unknown address holds the
// root layout's title twice once hydrated, and for a moment its tab can show
// that title instead of its own, which is what CI read. Two pages are compared
// by the titles they settle on.
async function shownBy(page: Page) {
  await expect(page.getByRole("heading").first()).toBeVisible();
  return {
    title: await page.title(),
    titles: await page
      .locator("title")
      .evaluateAll((titles) =>
        Array.from(new Set(titles.map((title) => title.textContent))).sort(),
      ),
    headings: await page.getByRole("heading").allInnerTexts(),
    robots: await page
      .locator('meta[name="robots"]')
      .evaluateAll((metas) =>
        metas.map((meta) => meta.getAttribute("content")),
      ),
  };
}

// The words of the backoffice: its title (Backoffice, GLOSSARY.md), the staff
// roles as the code and the screens name them (Papel), and the staff itself
// (Conta de equipe).
const backofficeWords = [
  "Backoffice",
  "admin",
  "Admin",
  "instructor",
  "Instrutor",
  "equipe",
];

test.describe("signed in as a holder", () => {
  test.use({ storageState: holderState });

  // The backoffice must not seem to exist to an account with no staff role:
  // its address shows what an address the app does not have shows. The two
  // pages stay open side by side, and the comparison is retried until both
  // have settled: a title the backoffice held and the unknown address did not,
  // a staff one for instance, keeps them apart, and the test fails.
  test("a holder who opens the backoffice gets the page an unknown address shows (A4.7)", async ({
    context,
    page,
  }) => {
    const unknownAddressPage = await context.newPage();
    await unknownAddressPage.goto("/pagina-que-nao-existe");

    await page.goto("/backoffice");

    await expect(page).toHaveURL(`${baseUrl}/backoffice`);
    await expect(async () => {
      const unknownAddress = await shownBy(unknownAddressPage);
      const backoffice = await shownBy(page);
      expect(backoffice.title).toBe(unknownAddress.title);
      expect(backoffice.titles).toEqual(unknownAddress.titles);
      expect(backoffice.headings).toEqual(unknownAddress.headings);
      expect(backoffice.robots).toContain("noindex");
    }).toPass();
    await expect(page.getByText("Backoffice")).toHaveCount(0);
  });

  // The answer as the server sends it, before any script runs: the static
  // shell the response starts with, then the page's payload streamed in it
  // (RSC). The status stays the shell's 200, as the gate refuses after the
  // answer has started. The path the holder typed comes back in the payload,
  // as the segments of the route: that is the address asked for, not the
  // backoffice's.
  test("a holder's answer for the backoffice, as the server sends it, is 200 with noindex and holds no word of the backoffice nor a link into it (A4.7)", async ({
    page,
  }) => {
    const response = await page.request.get("/backoffice", {
      maxRedirects: 0,
    });
    const body = await response.text();

    expect(response.status()).toBe(200);
    expect(body).toContain('<meta name="robots" content="noindex');
    for (const word of backofficeWords) expect(body).not.toContain(word);
    expect(body).not.toMatch(/href\W+\/backoffice/);
  });
});
