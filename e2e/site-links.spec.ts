import { pagesStillToBuild, walkInternalLinks } from "./support/links";
import { expect, test } from "./support/test";

// Seam 5, against the production server: the walk over the public pages' links
// (C3.8). From the home, every internal link is followed once, and none leads
// to the "not found" page, whether its status is 404 or 200, but those of the
// pages still to be built (pagesStillToBuild, e2e/support/links.ts).

test("no internal link, from the home, leads to the not-found page, but those of the pages still to be built, and every link to a section leads to an element that exists (C3.8)", async ({
  page,
}) => {
  const walk = await walkInternalLinks(page, "/");

  expect(
    [...walk.notFound].filter((path) => !pagesStillToBuild.includes(path)),
  ).toEqual([]);
  expect(walk.missingSections).toEqual([]);
  // The list does not outlive its items: a page that exists leaves it, and an
  // item that no page links to tests nothing.
  expect(
    pagesStillToBuild.filter((path) => !walk.notFound.has(path)),
    "items of the list whose page exists now",
  ).toEqual([]);
  expect(
    pagesStillToBuild.filter((path) => !walk.linkedFrom.has(path)),
    "items of the list that no page links to",
  ).toEqual([]);
  // The walk saw the pages the header, the footer and the sign-in link to.
  expect([...walk.linkedFrom.keys()]).toEqual(
    expect.arrayContaining(["/", "/entrar", "/cadastro", "/esqueci-a-senha"]),
  );
});
