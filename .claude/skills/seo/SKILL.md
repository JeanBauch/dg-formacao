---
name: seo
description: SEO and Core Web Vitals rules for public Next.js 16 pages: metadata, canonical, status codes, sitemap and robots, JSON-LD, images, fonts and scripts. Use when writing or reviewing public pages or their tests.
---

Rules for public, indexable pages in Next.js 16 (the exact version is in `package.json`). Private areas get `noindex` and stop here.

## Metadata

- Export `metadata` or `generateMetadata` from Server Components (`page.tsx`, `layout.tsx`) only; the App Router has no `next/head`.
- The root layout sets `metadataBase` and a `title` with `template` and `default`. A template applies to child segments only.
- Every indexable page sets `description` and `alternates.canonical`: absolute (via `metadataBase`), self-referencing, without tracking or filter parameters.
- Segment metadata merges shallowly: a page that sets `openGraph` replaces the layout's whole `openGraph` object.
- Fetch the record for `generateMetadata` and the page through one `React.cache`-wrapped data function.
- With Cache Components, `generateMetadata` that reads data uses `"use cache"` and returns strings, not `URL` objects.

## Status codes

- Call `notFound()` before any `<Suspense>` or `loading.tsx` starts streaming. After streaming starts, the status stays 200 (a soft 404), and Next adds `noindex` to the not-found page.
- A not-found that depends on the request (session, ownership) always comes after the shell under Cache Components, so it is a soft 404. Test it as `next-architecture` says under Verify.
- In this project, a course or a category that does not exist answers 200 with `noindex` (#136, D2.15 and D4.14; not in the code yet). The course's is on purpose: from R4 the decision depends on the session, and a 404 for the unknown alone would reveal a restricted course. The category's holds unless a test proves a real 404 without Proxy.
- Renamed public URLs use `permanentRedirect()` (308) or `redirects` with `permanent: true`.
- A filter combination with no results answers 200 with `noindex` and the empty state (#136, D2.12; not in the code yet).

## Indexing policy

- **Indexing switch** (#135, C9.5 to C9.7; not in the code yet): `SEARCH_INDEXING_ENABLED` opens indexing only when it is `true`. Absent, empty or `false`, it is closed in every environment, production included; any other value fails the configuration's validation. A closed build sends `X-Robots-Tag: noindex` on every response, fixed at build time, so opening it takes a new deploy. The E2E's build has it open; the account screens, the backoffice, the not-found and the maintenance page keep `noindex` even then.
- Private areas (student, lessons, login, checkout): `robots: { index: false, follow: false }` in the route group's layout, absent from the sitemap, and anonymous visitors are redirected to login.
- Pagination: one URL per page, each with a self-referencing canonical and `<a href>` links between pages.
- Sorting, internal search and reordering filters: `noindex`. Categories with real search value become paths (`/courses/category/js`) and enter the sitemap.
- Build the canonical from a closed allowlist of parameters; never echo the query string.
- A page that must be read as `noindex` stays crawlable: `robots.txt` never blocks it.
- Internal navigation uses `next/link`, which renders `<a href>`.

## Sitemap and robots

- `app/sitemap.ts` lists only canonical, indexable URLs with a truthful `lastModified`. Leave out `priority` and `changeFrequency`, which Google ignores. Above 50,000 URLs, split the sitemap with `generateSitemaps`, whose `id` is a `Promise<string>`.
- `app/robots.ts` points to every sitemap URL.

## Structured data

- Render JSON-LD in a Server Component as a native `<script type="application/ld+json">` with `JSON.stringify(data).replace(/</g, '\\u003c')`, never through `next/script`. In this project one component does it, the only place that disables `react/no-danger` (#135, C9.8; not in the code yet).
- JSON-LD mirrors visible content, and only on pages Google can reach without login.
- Course page: `Course` with `name`, `description` and `provider` (an `Organization` with `name` and `sameAs`), plus `BreadcrumbList` with at least two items. Course names carry no prices or promotions.
- Catalog: `ItemList` of `ListItem` with `position` and the canonical `url`.
- Home: `Organization`, the church, and `WebSite`, the platform "DG Formação"; the address, the phone and the contact stay out while provisional (#135, C9.9). A public lesson preview: `VideoObject` with `name`, `thumbnailUrl` and `uploadDate`.
- Build each JSON-LD object in a pure, unit-tested function (`buildCourseJsonLd(course)`).

## Core Web Vitals

- The LCP image uses `next/image` with `width`/`height` (or `fill` with `sizes`) and `fetchPriority="high"` or `preload`. In this project the site's photos are not `next/image`: the LCP photo is a `Photo` (`src/ui/photos/photo.tsx`; skill `ui-design-system`, Photos) with `loading="eager"` and `fetchPriority="high"`. In lists, only the first visible row uses `loading="eager"`.
- Remote images that use `placeholder="blur"` provide a `blurDataURL`.
- Fonts come from `next/font` in the root layout.
- Third-party scripts use `next/script` with `afterInteractive` or `lazyOnload`.
- Reserve space for anything that streams in or loads late (skeletons with the final height, fixed embed dimensions).
- Interaction cost (INP) falls with fewer Client Components: render long outlines as server HTML (`<details>`), and hydrate only the toggle.

## Verify

Write the Playwright checks in [SEO-TESTS.md](SEO-TESTS.md) for every new public route. Lighthouse and the Rich Results Test run after deploy, against public URLs.

## Version traps

- `priority` on `next/image` is deprecated; use `fetchPriority="high"` or `preload`.
- The Course info rich result (`CourseInstance`, `offers`, `hasCourseInstance`) was retired in 2025; the Course list carousel remains.
- Google ignores `rel="next"`/`"prev"`, and the sitemap's `priority`/`changefreq`.
- Dynamic pages stream metadata into `<body>` for regular clients; HTML-limited bots get it in `<head>` (`htmlLimitedBots`).
- `next-sitemap` is unnecessary: `sitemap.ts` and `robots.ts` are built in.
