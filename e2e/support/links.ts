import type { Page } from "@playwright/test";

// What C3.8 asks of the public pages: every internal link, from the home, leads
// to a page that exists, and every link to a section of a page leads to an
// element that is there. The walk goes by what the browser shows: a page is the
// "not found" one by its content, since a "not found" decided as the request is
// read answers 200, not 404 (C4.2).

// The pages the links lead to that the other tickets of the spec create, which
// still answer "not found" (C3.8). Each of those tickets deletes its own item.
// When this spec ends, the catalog's is the only one left, and the spec D deals
// with it. The walk over the links (site-links.spec.ts) and the count of the
// prefetches (prefetch.spec.ts) leave them out.
export const pagesStillToBuild = [
  // The catalog, the spec D.
  "/cursos",
  // Quem Somos, which the ticket 7 ("Hero noturno e troca de tom do
  // cabeçalho, com o começo de Quem Somos") starts: it deletes this item.
  "/quem-somos",
  // Nossa Fé, which the ticket 9 ("Nossa Fé") builds: it deletes this item.
  "/nossa-fe",
];

export const notFoundTitle = "Página não encontrada";

// Whether the page the browser is on is the "not found" one: its title and the
// robots tag that keeps it out of the index, whatever the status.
export async function isNotFoundPage(page: Page) {
  const titles = await page.getByRole("heading", { level: 1 }).allInnerTexts();
  const robots = await page
    .locator('meta[name="robots"]')
    .evaluateAll((metas) => metas.map((meta) => meta.getAttribute("content")));
  return (
    titles.includes(notFoundTitle) &&
    robots.some((content) => content?.includes("noindex"))
  );
}

type InternalLinks = {
  // The paths the page links to, with no query and no fragment.
  paths: string[];
  // The fragment links of the page, each with the path it leads to.
  sections: { path: string; id: string }[];
  // The id of every element of the page.
  ids: string[];
};

// What a page in the browser links to, on the app's own origin: a link to
// another origin, an e-mail's and a telephone's are left out.
async function internalLinksOf(page: Page): Promise<InternalLinks> {
  return page.evaluate(() => {
    const paths = new Set<string>();
    const sections: { path: string; id: string }[] = [];
    for (const anchor of document.querySelectorAll<HTMLAnchorElement>(
      "a[href]",
    )) {
      const url = new URL(anchor.getAttribute("href")!, location.href);
      if (url.origin !== location.origin) continue;
      paths.add(url.pathname);
      if (url.hash.length > 1) {
        sections.push({
          path: url.pathname,
          id: decodeURIComponent(url.hash.slice(1)),
        });
      }
    }
    return {
      paths: [...paths],
      sections,
      ids: [...document.querySelectorAll("[id]")].map((element) => element.id),
    };
  });
}

export type LinkWalk = {
  // Each path visited, with the pages that link to it.
  linkedFrom: Map<string, string[]>;
  // The paths whose page is the "not found" one.
  notFound: Set<string>;
  // The links to a section of a page that has no element with that id.
  missingSections: string[];
};

// Visits `start` and every internal path found from it, once each, breadth
// first. The links of a "not found" page are not followed: it is where a
// broken link ends.
export async function walkInternalLinks(
  page: Page,
  start: string,
): Promise<LinkWalk> {
  const linkedFrom = new Map<string, string[]>([[start, []]]);
  const notFound = new Set<string>();
  const idsOf = new Map<string, Set<string>>();
  const sections: { from: string; path: string; id: string }[] = [];
  const queue = [start];

  while (queue.length > 0) {
    const path = queue.shift()!;
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    if (await isNotFoundPage(page)) {
      notFound.add(path);
      continue;
    }
    const links = await internalLinksOf(page);
    idsOf.set(path, new Set(links.ids));
    for (const section of links.sections)
      sections.push({ from: path, ...section });
    for (const target of links.paths) {
      const from = linkedFrom.get(target);
      if (from === undefined) {
        linkedFrom.set(target, [path]);
        queue.push(target);
      } else if (!from.includes(path)) {
        from.push(path);
      }
    }
  }

  const missingSections = sections
    .filter(({ path, id }) => !notFound.has(path) && !idsOf.get(path)?.has(id))
    .map(({ from, path, id }) => `${from} -> ${path}#${id}`);
  return { linkedFrom, notFound, missingSections };
}
