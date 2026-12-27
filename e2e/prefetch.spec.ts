import { adminState } from "./support/admin-state";
import { holderState } from "./support/holder-state";
import { pagesStillToBuild } from "./support/links";
import { prefetchResponsesOf } from "./support/prefetch";
import { expect, test } from "./support/test";

// Seam 5, against the production server: the prefetch of a page's links
// (NF-C5). The root layout asks only for the static shell of a link's page, so
// a prefetch runs no function and reads no session, and the links to the
// private pages are not prefetched at all. On the start, as a visitor, as a
// person signed in and as the staff, no prefetch answer is `no-store`, and no
// prefetch asks for a private page. The pages still to be built answer "not
// found", which is not static: they are left out of the count (C3.8).
//
// A window tall enough to hold the whole page, so the router prefetches every
// link it has. The prefetch is the router's, the same in every engine:
// Chromium.
test.use({ viewport: { width: 1280, height: 1400 } });

// The private pages, which the edge guards (src/proxy.ts).
const privatePaths = ["/conta", "/backoffice"];

// For each account, the start's links that keep the default prefetch, besides
// those of the pages still to be built: their prefetches are the sign that the
// router has prefetched what the page links to. The start is the page itself,
// which the router does not prefetch.
const accounts = [
  {
    name: "a visitor",
    state: undefined,
    // "Entrar" and "Criar conta" of the header, "Criar conta" of the footer,
    // and Quem Somos.
    prefetched: ["/entrar", "/cadastro", "/quem-somos"],
  },
  {
    name: "the seed's holder",
    state: holderState,
    // "Criar conta" of the footer, and Quem Somos: "Minha conta" is not
    // prefetched.
    prefetched: ["/cadastro", "/quem-somos"],
  },
  {
    name: "the seed's admin",
    state: adminState,
    // "Criar conta" of the footer, and Quem Somos: "Minha conta" and
    // "Backoffice" are not prefetched.
    prefetched: ["/cadastro", "/quem-somos"],
  },
];

for (const account of accounts) {
  test.describe(`as ${account.name}`, () => {
    test.use({ storageState: account.state });

    test("no prefetch of the start's links answers no-store, and none asks for a private page (NF-C5)", async ({
      page,
    }) => {
      const responses = prefetchResponsesOf(page);

      await page.goto("/");

      // Ready when every link the account keeps prefetched has its answer.
      await expect
        .poll(
          () =>
            account.prefetched.filter(
              (path) => !responses.some((response) => response.path === path),
            ),
          { message: "the links whose prefetch has not arrived" },
        )
        .toEqual([]);
      const counted = responses.filter(
        ({ path }) => !pagesStillToBuild.includes(path),
      );
      expect(
        counted.filter(({ cacheControl }) => cacheControl.includes("no-store")),
      ).toEqual([]);
      expect(
        responses.filter(({ path }) =>
          privatePaths.some(
            (privatePath) =>
              path === privatePath || path.startsWith(`${privatePath}/`),
          ),
        ),
      ).toEqual([]);
    });
  });
}
