---
name: next-architecture
description: Next.js 16 rules for rendering, Cache Components, Server Actions, data access layering, routing and authorization. Use when writing or reviewing pages, layouts, data access, mutations or auth checks.
---

Rules for Next.js 16 with Cache Components (the exact version is in `package.json`). Your training data predates this version: when an API looks unfamiliar or a rule conflicts with memory, these rules and `node_modules/next/dist/docs/` win.

## Expected config

`next.config.ts` has `cacheComponents: true`, `partialPrefetching: true` and `reactCompiler: true`. If one is missing, comment `NEEDS-DECISION:` on the ticket instead of coding around it.

## Rendering

- Components are Server Components. Put `"use client"` on the interactive leaf, and pass Server Components into it as `children` or props.
- Client Components receive serializable DTOs or promises, never raw database records. A promise passed down is read with `use()` inside `<Suspense>`.
- Indexable content renders on the server; content behind an interaction is invisible to crawlers.
- Context providers are Client Components that wrap `{children}`, placed as deep as possible, never around `<html>`.

## Static shell and Suspense

- Every runtime read (`cookies()`, `headers()`, `searchParams`, dynamic `params`, uncached fetch, `Date.now()`) sits inside a `<Suspense>` close to where it is read.
- Pass the `params` promise down and `await` it inside the boundary, not at the top of a layout.
- Per-user UI on a public page (enroll button, progress) is a leaf inside `<Suspense>` with reserved height; the rest stays in the static shell.
- That leaf has a prefetch cost: with `partialPrefetching`, a `<Link>` to a page that reads the session makes a dynamic prefetch, which reads it again (measured on a throwaway app with Next 16.5.1, #135). So the root layout exports `ensureStatic = 'shell'` (`node_modules/next/dist/docs/app/api-reference/file-conventions/route-segment-config/ensureStatic.md`), and a default `<Link>` asks for the static shell alone (NF-C5). The links to private pages have `prefetch={false}`, since their prefetch would still go through Proxy. No link of the site asks for the full prefetch (`prefetch={true}`), which would render on the server again even with the static shell. Tests: `e2e/prefetch.spec.ts`, "no prefetch of the start's links answers no-store, and none asks for a private page (NF-C5)", as a visitor, the seed's holder and the seed's admin; `src/domain/config/repository-files.test.ts`, "no link of src/ to a private page is prefetched". No test finds a full prefetch of a public page.
- Prefer `<Suspense>` near the data over `loading.tsx`. A route that must return a real 404 has no `loading.tsx` above its `notFound()` call.
- The status is fixed once the body starts streaming. A refusal decided from the request (session, role, ownership) runs inside `<Suspense>`, after the shell, so it answers 200: a not-found with the not-found page and `noindex`, a forbidden with the page's refusal. Only a check in Proxy, before rendering, returns a real 404 or 403 for it. A Server Action or Route Handler keeps its refusal status or result. Nothing that names the resource sits in the static shell: it renders below the check, inside the check's `<Suspense>`.

## Caching

- Nothing is cached unless it runs in `"use cache"`. Every cached function calls `cacheLife(...)` explicitly and `cacheTag(...)` with a tag from one module (`data/tags.ts`).
- Inside `"use cache"`, read no `cookies()`/`headers()`/`searchParams`: resolve the value outside and pass it as an argument. Session-derived caches use a non-exported `"use cache"` function that takes the `userId`.
- Cache keys and tags are plain text: no secrets or personal data in them.
- After a mutation in a Server Action: `updateTag(tag)` for read-your-writes. In a Route Handler or webhook: `revalidateTag(tag, 'max')`.
- Self-hosted with several instances, `revalidateTag` only reaches one instance: flag it with `NEEDS-DECISION:` (custom cache handler) rather than assuming it works.

## Mutations (Server Actions)

- An action is a public POST endpoint. Inside every action, in this order: read the session, authorize (including ownership), validate the input with a schema, call the data layer, update tags, return a minimal result.
- Take an id plus the change from the client; derive identity from the session and reread everything else.
- Expected failures (validation, conflicts) are return values shown with `useActionState`; `throw` only for the unexpected, caught by `error.tsx`.
- Actions run one at a time per client: never `Promise.all` actions; parallel work goes inside one action.

## Layers

| Layer          | Folder                              | Holds                                                                                                                                                                                                                                  |
| -------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model          | `src/domain/`                       | types, invariants, permission policies; pure, no `next/*`                                                                                                                                                                              |
| Data           | `src/data/`                         | `import 'server-only'`; queries, session checks, DTOs, `"use cache"` and tags                                                                                                                                                          |
| Actions        | `src/actions/`                      | `"use server"`; thin: validate → data → tags                                                                                                                                                                                           |
| Composition    | `src/app/`                          | Server Components that call `data/` and place Suspense; no inline queries                                                                                                                                                              |
| ViewModel      | `src/ui/<feature>/use-<feature>.ts` | client hook: UI state, `useOptimistic`, `useActionState`, named commands                                                                                                                                                               |
| View           | `src/ui/<feature>/`                 | props in, JSX out; no fetching, no rules                                                                                                                                                                                               |
| Infrastructure | `src/infra/<capability>/`           | provider adapters (`mailer`, `telemetry`, `heartbeat`) behind the application's own interfaces; only this layer imports a provider SDK                                                                                                 |
| Jobs           | `src/jobs/`                         | idempotent jobs, called only by the job's route (`/api/jobs/<name>`), which authenticates the caller before any job runs; the cleanups of `data/`, the record of runs and the measure of the database's size are called only from here |

`ui/` and `"use client"` files never import `data/`. Policies are pure functions in `domain/`, applied in `data/`.

Provider SDKs are imported only in `infra/`. Tests: `src/lint/boundaries.test.ts`, "provider SDKs stay in the infrastructure layer (A6.1)". The cleanups of `data/`, the writer of the record of runs (`recordJobRun`) and the measure of the database's size (`measureDatabaseSize`) are imported only by the jobs layer, and the jobs layer only by the job's route; the lint refuses the rest (B4.11, B4.12). Tests: `src/lint/boundaries.test.ts`, "only the jobs layer reaches the cleanups, and only the job's route reaches the jobs layer (B4.11)", and in it "a cleanup or the record of runs imported from its module's interface elsewhere is an error, by name, alias, relative path or namespace" and "a cleanup's own file, or the record of runs', imported elsewhere is an error, by alias or relative path". The jobs' idempotence is each cleanup's own: "run again, deletes nothing and changes nothing" in `users-without-holder-profile.db.test.ts`, `rate-limit-cleanup.db.test.ts` and `security-events-purge.db.test.ts`.

The daily job (`runDailyJob`, B4.12) runs every step, even when one before it failed, records the run with `recordJobRun`, and pings the heartbeat only when every step went well: without the ping, the monitor alerts. Skill `data-layer`, Logs, has what each failure sends. Tests: `src/app/api/jobs/daily/route.db.test.ts`, "the record of a run and the heartbeat (B4.12)" > "a run whose steps all go well records one succeeded row, with the counts and the database's size, and pings the heartbeat once" and "when a cleanup fails, the others still run; the run is recorded failed with that step, its event goes to the error reporting, the heartbeat gets no ping, and the route answers 500".

The `heartbeat` capability is the `Heartbeat` interface, with one `ping()` (ADR-009, item 1). Its adapter is `httpHeartbeat`; `dailyJobHeartbeat`, the job's instance, is one that does nothing when the configuration has no URL, and only production has one (`DAILY_JOB_HEARTBEAT_URL`). Tests: `src/infra/heartbeat/http.test.ts`, "a ping asks the heartbeat's URL with GET"; `src/infra/heartbeat/index.test.ts`, "with the heartbeat's URL in the configuration, a ping reaches it" and "without it, a ping sends nothing"; `src/domain/config/env.test.ts`, "the URL of the daily job's heartbeat (B4.12)".

No absolute URL leaves the server whole, to Sentry or to the traces' export. The heartbeat's URL is a secret, with its token in the path. A span whose name or text attribute holds an absolute URL is sent with its origin alone (`originsOnly`, `attributesWithOriginsOnly`), and the breadcrumb of a request the server sends (category `http`) carries the origin alone (`originOf`). The rule is general in the code; the two tests prove the case of the heartbeat's ping, and none sends another URL. Tests: `src/infra/telemetry/export.test.ts`, "the export (B4.3)" > "an outgoing request's URL, as a ping of the heartbeat through Next.js's fetch, is sent by its origin alone"; `src/infra/telemetry/sentry.test.ts`, "a request the server sends, as a ping of the heartbeat" > "goes in the next event's breadcrumbs by its origin alone".

## Routing

- Public and authenticated areas are separate route groups. A group's name is in the RSC payload of every page under it, a refused answer's too, so it names no role and no restricted area: `(public)`, `(app)`, `(restricted)`, not `(admin)`. Groups organize; they protect nothing.
- `generateStaticParams` returns at least one param (an empty array fails the build). Reject unknown params with `notFound()`.
- `proxy.ts` (formerly `middleware.ts`) does optimistic cookie checks and redirects only, with a `matcher` that excludes static assets. It reads no database.
- **A not-found decided from the request, after the shell, is mounted by Next inside the closest layout.** So each route group whose layout brings the header has a `not-found.tsx` with the content alone (`src/app/(site)/not-found.tsx`), and the root one, which serves an address no route matches, brings the header too (`src/app/not-found.tsx`): with the root one alone, the header showed twice. The not-found's title is a `<title>` element of the component (`src/ui/site/not-found-content.tsx`), not the route's metadata, which does not reach `<head>` when the decision comes after the shell, so both documents hold the same titles. Test: `e2e/backoffice.spec.ts`, "a holder who opens ${path} gets the page an unknown address shows (A4.7)", which compares the titles, the headings, the one header and the one footer.
- `error.tsx` receives `{ error, retry }`; call `retry()` to refetch and re-render. Every page sits below an `error.tsx` in the app's language, one per route group: a page with none above it gets Next's built-in error page, in English.

## Authorization

- Deny by default. Check permissions on every request in the data layer, every Server Action and every Route Handler; checks in layouts, pages or `proxy.ts` are UX only.
- Scope queries by ownership (`where: { id, instructorId: user.id }`) so a forgotten check cannot leak another user's record (IDOR).
- When a ticket touches sessions, roles, enrollment or ownership, read [RBAC.md](RBAC.md) first.

## Verify

- `pnpm build` passes (it fails on a `server-only` import in client code, on runtime reads outside Suspense, and on removed route configs).
- Data-layer and action tests run as at least three users: owner, another user of the same role, and anonymous.
- A 404 decided before streaming (from public or cached data, with no `<Suspense>` or `loading.tsx` above the `notFound()`) is asserted on `response.status()`, not only on the rendered text.
- A not-found decided from the request answers 200. Assert the 200 and what the page shows against an unknown address: the set of the document's `<title>` elements, the headings and `noindex`. Not the tab title: both documents hold the root layout's title and the not-found's `<title>` element (Routing), and which comes first, the one the tab shows, varies between runs. Also assert that nothing naming the resource is in the raw response, static shell and RSC payload included. A forbidden decided from the request answers 200 too: assert the 200, the refusal, and that what it guards (a form, the data) is not in the raw response.
- The RSC payload carries the requested path as the route's segments, each a quoted string. Strip those segments from the raw response before searching it for the resource's words, rather than skipping the words that match a segment: a text that uses them, such as a loading message naming the screen, is still caught.
- With Cache Components, a client navigation keeps the previous page in the document, hidden by React's `<Activity>` (`node_modules/next/dist/docs/01-app/02-guides/preserving-ui-state.md`). In an E2E after a link click, locate fields by role, which skips hidden elements; `getByLabel` finds both pages' fields.

## Version traps

- Removed: `export const dynamic`, `revalidate`, `fetchCache`, `dynamicParams`, `experimental.ppr`, `unstable_noStore`, sync `params`/`searchParams`/`cookies()`/`headers()`.
- Renamed: `middleware` → `proxy`; `unstable_cacheLife`/`unstable_cacheTag` → `cacheLife`/`cacheTag`; `error.js` `reset` → `retry`.
- Changed: `revalidateTag` needs a second argument; `updateTag` and `refresh` work only in Server Actions; `next lint` is gone (ESLint CLI); Turbopack is the default bundler.
