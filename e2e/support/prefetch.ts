import type { Page } from "@playwright/test";

export type PrefetchResponse = { path: string; cacheControl: string };

// Every answer the page's router gets to a prefetch, from here on: the path it
// prefetched and the answer's Cache-Control. Next.js's router marks the
// request of a prefetch with its own header, `next-router-prefetch`. The list
// grows as the page goes on, so a test reads it once the prefetches it waits
// for have arrived.
export function prefetchResponsesOf(page: Page) {
  const responses: PrefetchResponse[] = [];
  page.on("response", (response) => {
    if (response.request().headers()["next-router-prefetch"] === undefined)
      return;
    responses.push({
      path: new URL(response.url()).pathname,
      cacheControl: response.headers()["cache-control"] ?? "",
    });
  });
  return responses;
}
