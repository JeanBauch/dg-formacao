import { walkInternalLinks } from "./support/links";
import { expect, test } from "./support/test";

// Seam 5, against the production server: the walk over the public pages' links
// (C3.8). From the home, every internal link is followed once, and none leads
// to the "not found" page, whether its status is 404 or 200, but the ones of
// the list below, which are the pages the other tickets of the spec create.
// Each of them deletes its own item. When this spec ends, the catalog's is the
// only one left, and the spec D deals with it.
const pagesStillToBuild = [
  // The catalog, the spec D.
  "/cursos",
  // Quem Somos, which the ticket 7 ("Hero noturno e troca de tom do
  // cabeçalho, com o começo de Quem Somos") starts: it deletes this item.
  "/quem-somos",
  // Nossa Fé, which the ticket 9 ("Nossa Fé") builds: it deletes this item.
  "/nossa-fe",
];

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
