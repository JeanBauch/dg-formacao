---
name: data-layer
description: Postgres data layer with Drizzle ORM 0.45 in this project, covering the `app` schema, connections, owner-scoped queries, transactions, idempotent writes, IDs, search text and database tests. Use when a change touches `src/data/`, the Drizzle schema, a migration, or a test that hits the database.
---

Rules for this project's data layer. Pinned versions: `drizzle-orm` 0.45.x with `drizzle-kit` 0.31.x. Parts of the Drizzle docs already describe 1.0 (RC) APIs and file layouts. The installed package and these rules win.

The decisions behind these rules are in ADR-007 and ADR-009 (`docs/adr/`), and the authorization pattern is in [RBAC.md](../next-architecture/RBAC.md).

## Plain Postgres

- Every table, enum and index lives in the `app` schema. Declare `export const app = pgSchema('app')`, then `app.table(...)` and `app.enum(...)`. Better Auth's tables are generated into the same schema (skill `auth-identity`).
- The database is plain Postgres reached only by this app. Access control is enforced in `src/data`, with no RLS policies. The database adds a second barrier through three roles (app, migrations and read-only), which the roles script sets up after the migrations, not the schema (see [MIGRATIONS.md](MIGRATIONS.md)). The read-only role reads the security log, the audit log and the record of runs (`job_runs`), and no other table. Supabase is a host only: its client libraries, Auth, Storage, Realtime and Data API stay out of the code.
  - Tests, in `src/data/db/roles.db.test.ts`: "the read-only role (A1.3, A5.8, B4.12)" > "reads the %s table", "cannot read any other table of app, Better Auth's tables with secrets included" and "cannot insert, change or delete a row of any table of app, the two logs included"; "the application role and the record of runs (B4.12)" > "inserts a row" and "cannot read, change, delete or truncate a row".
- The record of runs, `job_runs`, belongs to the `audit` module, and only the daily job writes it (`recordJobRun`, B4.12). The job inserts one row per run, in one statement at its end and with no `returning`, so the application role only inserts there (part 2 of the roles script, see [MIGRATIONS.md](MIGRATIONS.md)). The writer is in the lint list of the daily job's data functions: only the jobs layer imports it (skill `next-architecture`, Layers). Test: `src/lint/boundaries.test.ts`, "a cleanup or the record of runs imported from its module's interface elsewhere is an error, by name, alias, relative path or namespace".
- Extensions live in the `extensions` schema, created by the first custom migration. Test: "install pg_trgm in the extensions schema" in `src/data/db/migrations.db.test.ts`. Reference them schema-qualified, so no query depends on the connection's search path.

## Connections

- `src/data/db/client.ts` is the only client: `postgres(env.DATABASE_URL, { prepare: false })` passed to `drizzle({ client, schema })`.
  - `DATABASE_URL` is Supabase's transaction pooler, which rejects prepared statements. That is why `prepare: false` is set.
- `DATABASE_URL_DIRECT` is the session pooler (IPv4, port 5432), for drizzle-kit, part 2 of the roles script (`scripts/db-roles.mts` reads it as the migrations role) and backups only. App code imports `env.DATABASE_URL` alone.
- The client is the only module-level state in `src/data`. An `AsyncLocalStorage` that only carries a mark inside one call, keeping nothing between requests, does not count as state, such as the invite's mark in `src/data/auth/emails.ts` (skill `auth-identity`, EMAIL-LINKS.md, E-mail).

## Columns

- **IDs:** UUIDv7 generated in the app, `uuid('id').primaryKey().$defaultFn(() => uuidv7())`, with `uuidv7` from the `uuid` package. Better Auth's tables, the account's `user` included, keep the `text` id its CLI generates, and the same generator fills it (`advanced.database.generateId: () => uuidv7()`). A column that references a Better Auth table is `text`, such as `text('user_id')`, never `uuid`.
- **Timestamps:** `timestamp('created_at', { withTimezone: true }).notNull().defaultNow()`, stored in UTC.
- **Names:** snake_case column names declared explicitly; camelCase TypeScript keys. Keys to the account holder are `user_id` (skill `auth-identity`).

## Queries

- **Owner-scoped:** every read or write of a profile's data filters by the session's user in SQL. A profile's rows join through `profiles.user_id = userId`. The filter sits in the query itself, so a missed check elsewhere still returns nothing.
- **DTOs out:** select the columns the caller needs and return a DTO; raw rows stay inside `src/data`.
- **Catalog scope:** catalog reads take the scope (`standard` | `child`) as an argument and apply RN-04 in the `WHERE` clause. A restricted course adds a condition of its own (Unverified, Course access, below).
- **Lists:** paginate (24 per page, RF-CAT-08) with a stable order that ends in `id`.

## Writes

- **Transactions:** a multi-statement change runs in `db.transaction(async (tx) => ...)`, with every statement on `tx`.
  - A thrown error rolls back; `tx.rollback()` aborts on purpose (no code calls it yet).
  - E-mail, storage and HTTP calls happen after the commit, inside `after()` when the response should not wait for them.
- **Idempotent by constraint:** enrollment and lesson completion upsert on their unique keys with `onConflictDoNothing({ target: [...] })` or `onConflictDoUpdate`. A double click or a retry then changes nothing (RNF-DAD-02).
- **Read-then-write:** a write that depends on a read runs with that read in one transaction. What keeps the read true until the commit depends on what it reads:
  - **Rows that exist,** such as course completion recalculated from lesson progress (RN-03): read them with `.for('update')` (no code calls it yet).
  - **A parent row that exists, whose child rows may be written meanwhile:** the update lock on the parent (`FOR UPDATE`) queues with the inserts of the child tables, because a foreign key takes a shared key lock (`FOR KEY SHARE`) on the parent row. The child's absence is still read in a later statement, which sees what the insert committed. One statement that checks the child's absence and deletes the parent takes its snapshot of the database before it waits for the lock; as the parent was only locked, not changed, it is not read again, and the statement deletes the parent with the child just written. Example: the cleanup of the accounts without the holder's profile (A2.14) locks the accounts, then deletes them in the next statement. Test: `src/data/auth/users-without-holder-profile.db.test.ts`, "keeps one that gains the holder's profile while the cleanup runs", which goes red with the single statement in its place.
    - A lock that must hold one table only names that table, without its schema: a locking clause without a list locks every table the query reads. Drizzle 0.45 writes the schema there, which Postgres refuses, so write that statement as SQL, reusing Drizzle's conditions. Example: the cleanup of the accounts without the holder's profile (`deleteUsersWithoutHolderProfile`).
  - **That a row does not exist yet:** a row lock holds nothing, so two transactions both read none and both write. The transaction first takes an advisory lock of its own, `pg_advisory_xact_lock(hashtextextended(<key>, 0))`, and then reads, in a later statement: in read committed, Postgres's default, that read sees what the previous holder of the lock committed. The `xact` lock stays on one connection of the transaction pooler and ends with the commit or the rollback. The key names what must take turns, an operation, or an operation for one account or one day:
    - `first-admin-bootstrap`: every bootstrap of the first admin (A4.21). Test: `src/data/auth/first-admin.db.test.ts`, "two bootstraps at once, on a database without an admin (A4.21)".
    - `acceptance:<userId>`: the password definitions of one account, which record the acceptance. Test: `src/data/auth/password-definition.db.test.ts`, "sent twice at once > with the acceptance, records it once, and sets the password once".
    - `security-log-daily-cap:<day>`: the security log's overflow rows of a day that had none at the first read (A5.14), in `src/data/audit/security-events.ts`.
- **Bulk cleanup:** it sends the database no ids from the app, since Postgres takes at most 65,535 values in one statement (B4.13). It runs a fixed number of statements, whatever the number of rows (NF-6, NF-B1), and ids that one statement needs from another pass inside the database, in a statement with a CTE. Tests: "the cleanup's statements (NF-B1, NF-6)" in `users-without-holder-profile.db.test.ts` and `rate-limit-cleanup.db.test.ts` compare the statements and their values with 2 and with 20 rows, and "the purge's statements (NF-6)" in `security-events-purge.db.test.ts` compares the statements; in `src/app/api/jobs/daily/route.db.test.ts`, "the daily job with 70,000 accounts without the holder's profile (B4.13, NF-B1)" compares the statements' text with 2 and with 70,000 accounts.
- **Deletion:** courses, modules and lessons are archived, not deleted (comes in R1, with the catalog tables: no table has the archive column yet); personal data is deleted for real (RN-15). One exception to archiving, decided for R1 and not in the code yet (#136, D7.10): reimporting the code of a draft that was never published replaces it whole, deleting its modules, its lessons and the videos only it used, and the course keeps its ID. A course in review, published, archived, or back to draft after being published refuses the line.

## Failures that carry values

A read or a write whose values hold a secret or personal data, and whose error can reach Next.js's log, catches the failure and logs only its name and code (`loggable`, in the app's logger, see Logs below). It then throws a new error with no cause: the failed query's error holds its values, and Next.js prints a thrown error with its causes (RNF-OBS-01). Three cases so far: the session gate's read (`src/data/auth/session.ts`), the invite's write (`runInviteWrite`, `src/data/auth/staff-invite.ts`) and the read by a password reset link's token (`resetLinkRequirements`, `src/data/auth/reset-link.ts`, skill `auth-identity`). Tests: `session.db.test.ts` and `password-definition.db.test.ts` check that the thrown error has no `cause` and that neither it nor the log carries the value; the invite's write (`invite-staff.db.test.ts`, "an invite whose write fails in the database (A4.5)") checks that neither the error nor the log carries the e-mail or the name, and no test of it reads `cause`.

## Logs

- **Every log record goes through the app's logger** (`logger`, in the telemetry's infrastructure), never straight to the console or through a library's own logger: each record is one line of JSON and, with the export on, an OTLP log record (B4.2). The `telemetry` interface (`telemetry.warn`, `telemetry.error`) writes through the `logger` too, so what it reports reaches the log by the same path.
- **A record names its event in kebab-case**, such as `email-send-failed`. A convention: no test checks the spelling, and every event in `src` today follows it.
- **A record holds only the keys of the closed list** (`logKeys`): the five the logger fills itself (`level`, `event`, `trace_id`, `release`, `env`) and the ones a record may add. A key off the list is refused by the type and dropped at run time, so no personal data reaches the log (RNF-OBS-01, RNF-SEG-15).
- **A new field joins the list, and the seam 3 test of the logger** ("the closed list of keys (B4.2, NF-B4)"), with the list at 50 keys at most: the provider's dataset takes up to 256 fields.
- **The `error` key takes only what `loggable` makes of a failure.** `loggable` is the one function that produces its type: the failure's name and the database's error code, never its message, which for a failed query carries the values it sent.
- **A failure goes by what the code does with it (B4.4, B4.5).**
  - **Caught and not rethrown:** it goes through `telemetry.error(event, error)`, never only through the `logger`. The record in the log is the same, with the failure's name and code, and Sentry gets an event: the name, the code and the stack, never the message. The health check is an exception, below.
  - **Rethrown, or ending in a 500 answer:** it reaches Sentry without a call of its own, through the server's instrumentation (`onRequestError`) or, for the auth routes, through the HTTP handler's `auth-request-failed` and `auth-request-server-error`.
  - **A sign-in's write failure follows the answer.** In a refused sign-in (401), `sign-in-record-failed` and `sign-in-failed-sign-ins-update-failed` each make an event of their own: the answer tells nobody, and the HTTP handler sends nothing to Sentry. With the session created, the answer is a 500, and only the handler's event goes.
  - **A cleanup that fails inside a request that already ends in 500 stays in the log only**, so that the request keeps its one event: `sign-in-session-delete-failed` and `sign-up-user-delete-failed`.
  - **The daily job goes on after a step that fails (B4.12).** It runs every step, the three cleanups and the measure of the database's size, even when one before it failed. Each step that fails goes through `telemetry.error` under an event of its own, `daily-job-<step>-failed`, and the run is recorded `failed` with the step's name: the route answers 500 with no body. A ping of the heartbeat that fails goes under `daily-job-heartbeat-failed`, and the route still answers 200, with the run `succeeded`. The event `daily-job-failed`, the route's since #73, now covers only the write of the record of runs: the route answers 500, with no ping.
  - **An exception, a failed e-mail send:** the log gets the record of every failure (`email-send-failed`), and Sentry gets at most one warning per UTC day and per kind of failure, through the daily mark (`warnOnceInDay`, skill `auth-identity`, EMAIL-LINKS.md, "E-mail"). Only the failure of the mark itself makes an event for each occurrence (`email-send-mark-failed`, through `telemetry.error`).
  - **An exception, the health check (`GET /api/health`, B3.1):** when the database fails the check, the log gets the `health-check-failed` record and Sentry no event. The route is public, with no limit per client, and the monitor is to call it every 3 minutes (#87), so one event per call would spend the month's quota during a fall; the monitor's alert is what tells of one.
  - **An expected result (4xx):** it is no unexpected error, so it does not go through `telemetry.error` and no event reaches Sentry. Better Auth's own lines are another matter: skill `auth-identity`, HTTP-HANDLER.md, "Unverified: what Better Auth's own lines send".

Tests: `src/infra/telemetry/logger.test.ts`, "the closed list of keys (B4.2, NF-B4)" > "has at most 50 keys, and every record's keys are in it", "every key of the list a record may add reaches the record", "a key off the list is refused by the type and dropped at run time" and "the error key takes only what loggable() made of a failure". For the rule above: `src/infra/telemetry/sentry.test.ts`, "an unexpected error of the server (B4.4)" and "the same event twice in a row" > "an unexpected error reaches Sentry each time"; `src/instrumentation.test.ts`, "an error of a request served on Node goes to the error reporting" (that `onRequestError` hands the error to the reporting: no test shows Next.js calling it for the failures above); `src/data/auth/unexpected-errors.db.test.ts`, "an expected result sends no event to Sentry (B4.5)" and "an unexpected failure of a route sends one event to Sentry (B4.5)". For the sign-in's writes: `unexpected-errors.db.test.ts`, "a write of a sign-in that fails sends one event to Sentry" > "its own, when the sign-in is refused with 401: $name", "its own, when the account's lock refuses the sign-in: the security log's record" and "the handler's, when its session had been created and it answers 500: $name". For the cleanups, the one event of the request: the group "a cleanup that fails in a request that has failed already sends no event of its own"; the log record of `sign-up-user-delete-failed`: `sign-up.db.test.ts`, "when deleting the new user fails too, the sign-up still answers its error without a session, and the log records both failures". Not verified by a test: that `sign-in-session-delete-failed` reaches the log (`sign-in.db.test.ts` checks only that it does not, when the cleanup works). For the e-mail's exception: `email-send-failure.db.test.ts`, "the daily events of the e-mails that fail (B4.8)" and "when the day's mark of a failed e-mail fails too". For the daily job: `src/app/api/jobs/daily/route.db.test.ts`, "the record of a run and the heartbeat (B4.12)" > "when a cleanup fails, the others still run; the run is recorded failed with that step, its event goes to the error reporting, the heartbeat gets no ping, and the route answers 500", "when the record of the run fails, the route answers 500, the failure goes to the error reporting as the job's, and the heartbeat gets no ping" and "when the heartbeat refuses the ping, the route still answers 200, the run stays succeeded, and the failure goes to the error reporting under its own event". For the health check's exception: `src/app/api/health/route.database-down.db.test.ts`, "the health check, with the database out of reach (B3.1)" > "logs the failure by its name and code" and "sends no event to Sentry".

## Schema changes

Follow [MIGRATIONS.md](MIGRATIONS.md) for every schema change. Each migration expands or contracts, and each runs against the code already in production.

## Tests

- Data functions run against a real Postgres 17: the CI service container, or Docker locally. Drizzle is never mocked.
- The tests that hit the database run in their own Vitest project with `fileParallelism: false`, which applies per project. The domain and lint projects use no database and may run alongside it.
- That project's `globalSetup` runs part 1 of the roles script (with the container's superuser), the migrations and part 2, the same scripts as production. They are tested on every run. The migrations run once there and again in two tests of `src/data/db/roles.db.test.ts`, which run part 1, the migrations and part 2 over the same database: "run again with the migrations, in the same order, changes nothing" and "part 2 gives the application role the rows of tables that existed before it ran".
- The tests use their own database in the same container, apart from the development one. Its URL is fixed in the test config with the container's fictitious credentials, and is the same in CI, so there is no test env file.
- That project resolves React with the `react-server` condition, so a test can render Server Components in one request (`inOneServerRender`, `src/test/server-render.ts`). It also resolves `next/navigation` to its server variant, as Next's compiler does in server code, so a data function that imports from it gets that variant in the test (`vitest.config.mts`). Test: `src/data/auth/header-session.db.test.ts`.
- The code under test connects as the app role, so the refusals are real. Cleanup between files uses the migrations role, because the app role cannot delete audit rows. Each file truncates the `app` tables it uses, the rate-limit table included.
- Each test uses its own simulated IP, from a helper over the ranges reserved for documentation (RFC 5737), which are valid in `inet`. Rate-limit and lockout tests control the IP on purpose.
- Authorization tests follow RBAC.md (owner, another user, anonymous). Add a child profile wherever the catalog scope applies.
- Seed and fixture data are fictitious (RNF-QUA-02).

## Version traps

- Schema-scoped tables use `app.table('name', ...)`. The call form `pgSchema('app')('name', ...)` is from old releases.
- Relational queries use `relations()` with `db.query.<table>.findMany({ with })`. `defineRelations` belongs to 1.0.
- drizzle-kit 0.31 writes flat `drizzle/NNNN_name.sql` files plus `drizzle/meta/`. Folder-per-migration layouts in the docs belong to 1.0.
- `drizzle-kit push` targets a throwaway local database only. Shared databases change through committed migrations.

## Unverified

No code or test backs these rules yet. The first three belong to the catalog, which arrives in R1: no `courses` or `media_objects` table exists. They are the intended design; check each against the code when the catalog lands. The index snippet and the search text rule are also in the Unverified part of [MIGRATIONS.md](MIGRATIONS.md).

- **Derived columns** (`content_format`, totals, `search_text`): each comes from one pure function in `src/domain`, and every write path that changes an input calls it.
- **References, never URLs:** files are referenced through `media_objects.id` and videos through `videos.id`. URLs are generated at read time.
- **Search:** normalize the term with the same `normalizeSearchText` that writes `courses.search_text`, escape `%` and `_`, then use `ilike`, which the GIN trigram index serves.
- **The check of the roles in the pipeline reads `job_runs` too** (B3.5). Its step belongs to #79, and to #84 in production: no code or workflow has it yet. Until then, only the tests of `src/data/db/roles.db.test.ts` above prove the roles' reach.

### Course access (requirements v2.9)

No code yet. The rules come from RF-CAT-13 and 14, RF-HOM-10, RF-ADM-18, RN-04, RN-15 and sections 4, 7.2, 9.5, 9.12.2 and 10.4; each one names the slice that brings it. They cover public pages too: caching, the sitemap, metadata and JSON-LD.

- **Policy (R1):** `access_policy` is `free` or `by_grant`, the restricted course (Curso restrito, `GLOSSARY.md`). It is not a target audience.
- **One rule** decides the access to a course, for the course page, enrollment, lessons and `/media/{id}`. A restricted course requires an access grant of the session's account **and** the usual rules: published, or archived with an enrollment (RN-01), and the child scope (RN-04). In R1 the rule lets only `free` through; R2's enrollment, lessons and media use it; R4 adds the grant.
- **Cache (R1):** every cached query reads only `free` courses: catalog, home, search, "Mais populares" and sitemap. The cache stays per catalog scope.
- **The account's granted courses (R4),** in the catalog filter and the home section "Especiais" (a provisional label), are read per session, never in `"use cache"`, not even one keyed by the account: an exception to the session-derived cache of skill `next-architecture`.
- **Public surface (R1):** a restricted course is absent from the sitemap, the metadata and the JSON-LD. Without a grant, the visitor included, the answer is the same as for an address that does not exist, with `noindex`.
- **The granted account's page (R4)** has `noindex` too, and is read outside the cache.
- **Grants (R4):** they belong to the account (`user_id`), not to a profile. The list of grants shows only to the admin; the access check reads only the grant of the session's account. A revocation takes effect at once: the enrollment and the progress stay, hidden. Deleting the account deletes its grants, and the audit log stays as it is. The table's name is for the R4 spec.
- **Tests:** a granted account, an account with no grant, a visitor and a child profile of the granted account.