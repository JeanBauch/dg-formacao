---
name: auth-identity
description: Accounts, sessions, profiles and staff roles with Better Auth 1.7 in this project, covering the session gate, the active profile and child PIN, the catalog scope, and staff session rules. Use when a change touches sign-up, sign-in, password reset, e-mail verification, `src/data/auth/`, profiles, the child catalog, staff roles or the Better Auth config.
---

The project layer over [RBAC.md](../next-architecture/RBAC.md), which already covers the `can()` decision function, where each check runs, and the three-user tests. The rules below come from ADR-008 and the spec (RF-AUT, RF-PRF, RN-04, DP-13). Pinned version: `better-auth` 1.7.x. Where an installed Better Auth skill or a doc example disagrees with this file, this file wins.

## Names

Better Auth's names are used in the database and in code. The glossary names stay in UI text, issues and ADRs.

| Better Auth | Glossary | In this project |
| --- | --- | --- |
| `user` | Conta (the adult holder) | Table `app.user`. Quote `"user"` in raw SQL, since it is a reserved word. Keys to it are `user_id` / `userId` |
| `account` | Identidade de login | One row per sign-in method. In code, *account* always means this |
| `session` | Sessão | One per device |
| `profiles` (ours) | Perfil | Owns enrollments and progress. `kind` is `standard` or `child` |

## The session gate

Identity comes from three helpers in `src/data/auth/`:

- `verifySession()`, wrapped in `React.cache`, reads the session through `auth.api.getSession` and answers one of three things: `{ userId, roles, emailVerified, sessionId, sessionCreatedAt }`; `null` without a session; or `"reauth"` for a staff session more than 12 hours old, decided by the roles the account has at that read (STAFF.md). `currentUser()`, the user's page read, passes `null` and `"reauth"` on as they are.
- `requireActiveProfile()` returns `{ profileId, kind, scope }` for the current session, or redirects to "Quem está assistindo?" (RF-PRF-03). Neither the gate nor the screen has code yet: both come in R3.
- `requireStaff({ route, capability? })` is the staff gate: it answers with the allowed session or with why not (STAFF.md).

**The site's header reads the session through the same gate.** `headerSession()` (`src/data/auth/header-session.ts`) answers only `"visitor"`, `"signed-in"` or `"staff"`, and serves no private data. Without a session cookie it answers `"visitor"` before any query. When the database fails the read it answers `"visitor"` too, with the failure in the log, so a public page still answers. A `"reauth"` session is `"signed-in"`, with no backoffice. Tests, in `src/data/auth/header-session.db.test.ts`: "the header's session of a visitor (NF-C1)" and "the header's session of a person signed in, in one render (NF-C2)", which count the statements; "the header's session of each account (C3.2)"; "the header's session of a staff session past its 12 hours (C3.2)"; and "the header's session when the database fails the session read (C3.4)".

Every `src/data` function, Server Action and Route Handler that serves private data starts with one of these, save the two exceptions read below. **Deny by default:** a missing session, profile or capability, or a `"reauth"`, ends the call before any query runs. `"reauth"` is not `null`, so a caller that checks only for `null` lets it through.

**First exception: a read by a password reset link's token.** `resetLinkRequirements(token)` (`src/data/auth/reset-link.ts`) tells the "Redefinir senha" screen (#24) whether to ask the acceptance and what the shortest password is: the screen reads it before it shows the form. Whoever opens the link usually has no session, so the token is the proof, as in Better Auth's own reset routes. A read may skip the session only when both hold:

- it is made by the token of a valid password reset link, neither expired nor used;
- it answers only about what whoever has the link can already do with it: set that account's password.

For an invalid link it answers `null`. When the database fails the read, only the failure's name and code reach the log, and the error thrown has no cause, as in the session gate: the failed query's values hold the link's token, and Next.js prints a thrown error with its causes (RNF-OBS-01; skill `data-layer`, Failures that carry values). Tests, in `src/data/auth/password-definition.db.test.ts`: "what a reset's link asks of the person who opens it" and, inside it, "when the database fails the link's read".

**Second exception: the functions of the daily job (spec B).** The job runs with no person and no session, so no gate applies, and the rule read to the letter would forbid these functions. In the R0 they are the three cleanups of #25, and, since #74, the writer of the record of runs and the measure of the database's size (B4.12):

- `deleteUsersWithoutHolderProfile` (`src/data/auth/users-without-holder-profile.ts`): the accounts a sign-up left without the holder's profile (A2.14);
- `deleteExpiredRateLimitRows` (`src/data/auth/rate-limit-cleanup.ts`): the rate-limit counters no rule counts any more (A2.21);
- `purgeSecurityEvents` (`src/data/audit/security-events-purge.ts`): the security log's rows past the retention (A5.7);
- `recordJobRun` (`src/data/audit/job-runs.ts`): writes the row of a run in the record of runs, and returns nothing;
- `measureDatabaseSize` (`src/data/audit/job-runs.ts`): the database's size, in bytes.

A function may skip the gate by this exception only when all three hold:

- only the daily job calls it, never a request of a person;
- it returns numbers alone, such as how many rows it deleted or the database's size in bytes, or nothing, never an account's data;
- the job itself authenticates the call. The job's route (`/api/jobs/daily`) answers only to GET and, before any step runs, refuses with 401 every call that lacks `Authorization: Bearer <CRON_SECRET>`, comparing it in constant time (`isJobCaller`, `src/jobs`). Only the jobs layer imports the job's data functions, outside their own module and the tests, and only the job's route imports the jobs layer; the lint refuses the rest.

Without the exception named, a reviewer could not tell a job's function from one that forgot the gate. The tests of each function are those of its own cleanup (`users-without-holder-profile.db.test.ts`, `rate-limit-cleanup.db.test.ts` and `security-events-purge.db.test.ts`, next to each). Those of `recordJobRun` and `measureDatabaseSize` are in the job's route test, `src/app/api/jobs/daily/route.db.test.ts`, "the record of a run and the heartbeat (B4.12)" > "a run whose steps all go well records one succeeded row, with the counts and the database's size, and pings the heartbeat once".

Tests of the authentication and of the imports:

- the route, `src/app/api/jobs/daily/route.db.test.ts`, "the daily job's route (B4.11)" > "without the Authorization header, answers 401 and runs nothing" and "with a wrong Bearer, answers 401 and runs nothing";
- the route as served, with no proxy on the way, `e2e/daily-job.spec.ts`, "the daily job's route (B4.11)" > "without the Authorization header, answers 401";
- the comparison, `src/jobs/caller.test.ts`, "who may call the daily job (B4.11)": it proves that a wrong value, of the same length or not, an empty one and an absent one are refused without throwing;
- the imports, `src/lint/boundaries.test.ts`, "only the jobs layer reaches the cleanups, and only the job's route reaches the jobs layer (B4.11)" > "a cleanup or the record of runs imported from its module's interface elsewhere is an error, by name, alias, relative path or namespace".

Two statements of the condition are not verified by a test:

- **Only GET.** The route exports only `GET`, and Next.js answers 405 to a method a Route Handler does not export (`node_modules/next/dist/docs/app/getting-started/route-handlers.md`, "Supported HTTP Methods"). No test calls another method.
- **Constant time.** It comes from the code's design: the SHA-256 digests of the received header and of the expected one, always 32 bytes, are compared by `timingSafeEqual`. No test measures the time.

## Auth flows go over HTTP

Sign-up, sign-in, password reset and e-mail verification forms use the Better Auth client (`authClient`, which calls `/api/auth/*`). That path applies rate limiting and the CSRF and origin checks. Calls to `auth.api` from server code skip rate limiting, so server code uses `auth.api` only to read the session, to sign out, and for staff operations already behind `requireStaff`.

`proxy.ts` checks only that the session cookie exists (`getSessionCookie`) and redirects to sign-in, keeping the requested path (RF-AUT-07). Authorization happens in the gate.

A password-reset request answers an e-mail with no account exactly as an e-mail with an account, verified or not, and only an account gets a message (RF-AUT-04, confirmed in 1.7.15). Test: `src/data/auth/password-reset.db.test.ts`, "a password reset request (A3.5, U5) > answers an e-mail with no account exactly as an e-mail with an account, verified or not, and only the accounts get a message".

**An e-mail the server refuses, on the screens.** Better Auth 1.7.15 refuses an address it does not accept in two ways. Sign-up and the requests for a link (the password reset's and the confirmation's) refuse the whole request with the validation error `VALIDATION_ERROR`, before the route runs. The sign-in refuses inside its own route, with `INVALID_EMAIL`. A browser's own check takes addresses both refuse, such as one with no top-level domain. So:

- every screen that asks for an e-mail ties both refusals to the e-mail field (`src/ui/auth/texts.ts`, `use-sign-up.ts`, `use-email-link-form.ts`, `use-sign-in.ts`, `use-reset-password.ts`);
- a screen that spends something before the sign-in, such as the reset link, which works once, checks the e-mail before it spends: "Redefinir senha" does it with `isEmailAddress` (`src/domain/auth/email-address.ts`), the rule of the sign-in's domain check. The test that compares the two is in `src/data/auth/sign-in.db.test.ts`, "the e-mails the 'Redefinir senha' screen refuses before a reset".

Two review findings of #23 came from this difference, one in the sign-up and one in "Redefinir senha".

## Better Auth's installed code

When a doc example and the behaviour disagree, read the code that is installed: it is what runs. Paths from the repository's root, as of 1.7.15:

- **The package:** `node_modules/better-auth/dist/`, compiled `.mjs` files with their `.d.mts` types. The routes are in `api/routes/`, the rate limiter in `api/rate-limiter/`, the internal adapter in `db/internal-adapter.mjs`, the plugins in `plugins/`. The skill's files cite it as `better-auth/dist/...`.
- **The core:** `@better-auth/core` is a package of its own, which `better-auth` depends on and pnpm does not link at the root (there is no `node_modules/@better-auth`). It lives at `node_modules/.pnpm/@better-auth+core@<version>_<hash>/node_modules/@better-auth/core/dist/`: find it with the glob `node_modules/.pnpm/@better-auth+core@*`. It holds the endpoint builder (`api/`), the error codes (`error/codes.mjs`) and `isAPIError` (`utils/is-api-error.mjs`).
- **The package's own manifest cannot be resolved:** `require.resolve("better-auth/package.json")` and `import.meta.resolve` fail with `ERR_PACKAGE_PATH_NOT_EXPORTED`, because `exports` does not list it. Read the file by its path, `node_modules/better-auth/package.json`.

## Branches

- Changing `src/data/auth/auth.ts` or any Better Auth option (the routes that answer, the rate limit, the IP, the schema): [CONFIG.md](CONFIG.md), which points to the files below for the options with a topic of their own
- The password reset (its request, its completion, `passwordDefinition`, `afterPasswordReset`): [PASSWORD-RESET.md](PASSWORD-RESET.md)
- The sign-in's after-hook, the lockout and the security log of a sign-in: [SIGN-IN.md](SIGN-IN.md)
- An e-mail the app sends, the verification and confirmation links, the sign-up's confirmation: [EMAIL-LINKS.md](EMAIL-LINKS.md)
- The app's HTTP handler, what it refuses before the rate limit, the logs of an auth failure: [HTTP-HANDLER.md](HTTP-HANDLER.md)
- Adding a private page, changing the private area's layout or `proxy.ts`, the session's renewal, or the sign-up's call in the browser client: [PRIVATE-AREA.md](PRIVATE-AREA.md)
- Profiles, the active profile, the PIN, the child catalog scope, the holder's read-only view: [PROFILES.md](PROFILES.md)
- Staff roles, invites, staff sessions, sensitive actions, admin endpoints: [STAFF.md](STAFF.md)

## Tests

- RBAC.md's three users, plus a child profile of the owner and one staff account per role. The staff accounts come from the tests' helper, `src/test/staff.ts` (STAFF.md, Tests): reuse it.
- Auth flows are tested through HTTP (`/api/auth/*`), the path real users take. That way rate limits and enumeration behaviour are covered.
- E2E suites sign in once per role and reuse the stored state, which keeps them well under the rate limits. The exceptions:
  - A test that resets the password of a seed account, or locks it, goes in the Playwright project that runs after all the others (`testsThatRunLast` in `playwright.config.ts`), one test at a time: a reset revokes every session of the account, the stored state among them.
  - The file mailbox (`e2e/support/mailbox.ts`) is never emptied. For a recipient that other tests or runs use, read only the messages that arrive after the request (`messagesArrivingTo`); `messagesTo` is for a recipient of the test's own.
  - The staff: a test that invites signs in through the sign-in page, in a browser of its own with no session, because the invite asks for a sign-in of the last 10 minutes (STAFF.md, Staff session rules). A test that ages a session ages only the one it created, found by its token (`e2e/staff-reauth.spec.ts`). What ends a seed staff account's session with a new sign-in runs in the project that runs last, like the holder's reset tests.
  - An E2E of "Redefinir senha" needs a real link, because the screen does not show the form for a link that is not valid. Outside the project that runs last, the link comes from a holder the test itself makes, through the file mailbox.
