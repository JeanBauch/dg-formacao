# Better Auth config

Read before changing `src/data/auth/auth.ts`, the app's HTTP handler, the private area (its layout or `proxy.ts`) or the sign-up's call in the browser client. Each option carries the reason a doc example will not give you. The excerpts follow the code of `src/data/auth/`, with its comments shortened. Test files are in that folder unless a path says otherwise. In an excerpt, what is not in the code yet appears only as a comment that names the ticket bringing it; a reason may already describe such a piece. The `mailer` interface and the server's adapters live in `src/infra/mailer`.

```ts
const betterAuthInstance = betterAuth({
  basePath: authBasePath, // "/api/auth" (see Errors and logs)
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
    schemaName: "app",
    transaction: true,
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: holderPasswordMinLength, // RF-AUT-01 (see Reasons). Staff need 12: see STAFF.md
    requireEmailVerification: false, // see E-mail
    resetPasswordTokenExpiresIn: passwordResetLinkLifetime.seconds, // RF-AUT-04
    revokeSessionsOnPasswordReset: true, // A3.6 (see Reasons)
    sendResetPassword: sendPasswordResetEmail,
    // Runs once the reset has committed (see Reasons)
    onPasswordReset: (reset, request): Promise<void> =>
      afterPasswordReset(betterAuthInstance.$context, reset, request),
  },
  emailVerification: {
    sendOnSignUp: false, // see The sign-up's confirmation
    expiresIn: verificationLinkLifetime.seconds,
    sendVerificationEmail,
  },
  // Only with "Lembrar de mim" (see The private area's session)
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
      // A3.8 (see Reasons)
      "/request-password-reset": { window: 60, max: 3 },
      "/send-verification-email": { window: 60, max: 3 },
    },
  },
  // Only the R0 routes stay on (see Reasons)
  disabledPaths: disabledPaths({ signUpEnabled: env.SIGNUP_ENABLED }),
  onAPIError: { throw: true }, // see Errors and logs
  logger: { log: printAuthLog },
  hooks: { before: refuseIncompleteSignUp, after: afterSignIn },
  databaseHooks: {
    user: { create: { after: recordHolderProfileAndConsents } },
    session: {
      create: {
        // Drop the IP before the session row is written (RNF-SEG-15)
        before: async (session) => ({ data: { ...session, ipAddress: null } }),
      },
    },
  },
  advanced: {
    disableOriginCheck: false, // stated, or the tests skip the check (see Reasons)
    database: { generateId: () => uuidv7() },
  },
  // The top-level hooks take one middleware each, so the app's other hooks come in plugins (see Reasons)
  // admin with the staff roles (STAFF.md); nextCookies stays last
  plugins: [
    admin(adminAccess),
    signUpConfirmation,
    usedConfirmationLink,
    passwordResetRequest,
    passwordDefinition,
    signInLockout,
    nextCookies(),
  ],
});

const handler = servedOverHttp(betterAuthInstance); // see The app's HTTP handler

export const auth = { ...betterAuthInstance, handler, fetch: handler };
```

Covered by:

- `database`: `sign-up.db.test.ts`, "Better Auth's tables in the app schema (A2.5)"; `transaction`: "the after-hook of user creation".
- `minPasswordLength`: `sign-up.db.test.ts`, "the password of a sign-up (A2.4)"; the shared value, `src/domain/auth/password-strength.test.ts`, "the strength of a password (A2.4)".
- `revokeSessionsOnPasswordReset`: `password-reset.db.test.ts`, "changes the password and revokes every session of the account", "a sign-in with the old password that runs alongside the password reset (A3.6)" and "a password reset whose revocation after its commit fails".
- `onPasswordReset`: `password-reset.db.test.ts`, "of an account whose e-mail is not verified (A3.13)", "gains a password_reset_completed row with the time, the account, the full IP and the user agent", "gains no password_reset_completed row for a token the reset refuses" and "still completes the reset with the new password in force, and logs the failure without the IP, the user agent or the e-mail".
- `session`: `sign-in.db.test.ts`, "a sign-in with the right e-mail and password (A2.7)".
- `rateLimit`: `rate-limit.db.test.ts`, "the rate limit of the sign-in (A2.11)", "the rate limit of the sign-up (A2.11)" and "the rate limit of the requests that send an e-mail (A3.8)".
- `disabledPaths`: `routes.db.test.ts`, "the routes of Better Auth's HTTP handler (A4.17)"; `sign-up-closed.db.test.ts`, "with the public sign-up closed (A2.20)", where "a holder who has an account still resets the password by the e-mail's link" keeps the reset on.
- `hooks`: `sign-up.db.test.ts`, "a sign-up without the adult declaration or the acceptance (A2.3)"; `sign-in.db.test.ts`, "the security log of a sign-in (A5.1)", "a sign-in whose second check of the password fails", "sends the database the same 11 statements, whatever sessions, events and failed sign-ins the account already has" (NF-2) and "from a browser that holds a session's cookie, sends two statements more: that session read by its token, then deleted"; `password-reset.db.test.ts`, "is refused as a wrong password when it writes its session after the reset has ended, and keeps no session"; `sign-in-lockout.db.test.ts`, "the lockout of an account after failed sign-ins in a row (A2.15)", "the security log of a lockout (A5.1)", "the failed sign-ins of an account, counted again from zero (A2.17)", "a sign-in with the old password, refused after a password reset that crossed it", "failed sign-ins of one account at the same time (A2.18)", "a sign-in to a locked account (A2.16)", "the work of a sign-in to a locked account (NF-7)", "a sign-in whose update of the failed sign-ins fails", "a sign-in whose read of the lockout fails" and "a password reset whose count of the failed sign-ins from zero fails"; for the staff sign-in, `staff-sign-in.db.test.ts`, "a staff sign-in with the right password, of fewer than 12 characters (A4.11, U8)", "the security log of a staff sign-in (A4.13, A4.11)" and "a staff sign-in refused for a password of fewer than 12 characters, and the lockout (A4.11, A2.15)".
- `databaseHooks`: `sign-up.db.test.ts`, "a valid sign-up (A2.1)"; `sign-in.db.test.ts`, "the session of a sign-in (A5.4)".
- `advanced`: `sign-up.db.test.ts`, "the user's ID (A2.6)"; for `disableOriginCheck`, `sign-in.db.test.ts`, "a sign-in with a return address (A2.9a)", and `password-reset.db.test.ts`, "gains nothing for a request whose destination is on another domain".
- `plugins`: for the routes the `admin` plugin adds, `routes.db.test.ts`, "that the R0 does not use answer 404, the admin plugin's and the account's own included"; for `passwordResetRequest`, `password-reset.db.test.ts`, "the destination of a password reset request", "gains a password_reset_requested row with the time, the account, the full IP and the user agent" and "gains nothing for a request the reset refuses"; for `passwordDefinition`, `password-definition.db.test.ts`, "an invited person who opens the invite's link (A4.14, A4.15)", "an account that has already given the acceptance (A4.15)", "an account whose only consent row is of another document than the sign-up's (A4.15)", "a definition whose acceptance fails to be recorded", "the password a staff account sets by a reset's link (A4.19)", "a definition that sends the link's token in the address" and "what a reset's link asks of the person who opens it" (the same reading of the link); for the roles `admin` is configured with, `admin-permissions.db.test.ts` (STAFF.md); for `signInLockout`, the lockout's tests in the `hooks` line above. `signUpConfirmation` is covered in its section; for `usedConfirmationLink`, `email-verification.db.test.ts`, "a confirmation link opened again, within its hour (A3.2)", whose "sends the holder to the app's page with the error, and the e-mail stays confirmed" and "whose return address was changed to another domain sends nobody there" are its two tests. No test aims at `nextCookies`.
- The options that point to a section below are covered there too.

## Reasons

- **`after()` lives in the server's mailer adapters; the callbacks do not wait for the send.** The callback starts the send without awaiting it (see E-mail), so the response returns before the e-mail goes out. Response time then reveals nothing about whether the account exists, and the adapter's `after()` keeps the function alive until the send finishes. `after()` comes from `next/server` (ADR-009 rules out `waitUntil`). Tests swap in a fake adapter, which has no `after()`. **Confirmed: `after()` works inside Better Auth's e-mail callbacks** (they run in the request scope of the route handler), proven on the production server for the confirmation e-mail (#15, `e2e/email-confirmation.spec.ts`) and for the password reset's (#23, `e2e/password-reset.spec.ts`, "…(A3.12, U6)"), each together with the adapter's test (`src/infra/mailer/mailer.test.ts`, "the file adapter holds the send in after(), and the message reaches the mailbox only when Next runs it"): the file adapter writes a message only inside `after()`, which a mailbox with the link shows, whereas the E2E alone also passes without the deferral.
- **Only the R0 routes answer; everything else is in `disabledPaths`.** On: sign-up, sign-in, sign-out and `/get-session`; the password-reset request and completion (including the e-mail link); sending and confirming the e-mail verification. Everything else, the admin plugin's endpoints and the account's own (update user, change password or e-mail, revoke sessions) included, answers 404. A test walks the endpoints the installed version exposes, so a new endpoint after an upgrade breaks it and forces a decision. `disabledPaths` is checked only by the HTTP router, so the plugin's permission check still works when the server calls it (confirmed in 1.7.15, STAFF.md). Test: `admin-permissions.db.test.ts`, "the admin plugin's permission check, with its HTTP route disabled (A4.18, U11)".
- **`SIGNUP_ENABLED=false` also disables sign-up.** `/sign-up/email` joins `disabledPaths`; sign-in, reset, invite and bootstrap keep working. For the bootstrap and the invite with the sign-up closed (A2.20): `sign-up-closed.db.test.ts`, "the bootstrap still makes the first admin, who sets the password by the e-mail's link, signs in and invites".
- **The base URL stays out of the config: Better Auth reads `BETTER_AUTH_URL` itself.** The variable is part of the validated configuration (`src/domain/config/env.ts`): required and in https in staging and production; in every environment, the app's origin alone, because Better Auth leaves its base path out of an address that has a path of its own; optional in local and CI. With no `baseURL` option, the HTTP route takes the origin from each request when the variable is missing (1.7.15, `better-auth/dist/auth/base.mjs`). A link the server asks for outside a request, such as the invite's, has only the origin the variable gives. Test: `src/domain/config/env.test.ts`, "the base URL of Better Auth (A2.7)".
- **A reset's completion has a plugin of the app's own, `passwordDefinition`.** Its before-hook on `/reset-password` serves the invite's link and "Esqueci minha senha" alike: it finds the account from the link, asks the acceptance of an account that does not have it (STAFF.md, The acceptance with the password) and refuses a staff password of fewer than 12 characters (STAFF.md, Staff passwords). The sign-in check in STAFF.md stays as the second barrier.
  - It takes the token as Better Auth's route does (`tokenOf`), so a token sent in the address meets the same rules as one in the body. `linkUser` then reads the link through Better Auth's internal adapter. A link that opens no account goes on to Better Auth's route, which refuses it.
  - The staff refusal has a code of its own, `PASSWORD_TOO_SHORT_FOR_STAFF`, because the screens name Better Auth's `PASSWORD_TOO_SHORT` as the holder's 8 characters.

  Tests: the `passwordDefinition` ones in the `plugins` line above.
- **A confirmation link already used has a plugin of the app's own, `usedConfirmationLink`** (`used-confirmation-link.ts`, A3.2). A link is a signed token that Better Auth keeps nowhere, so 1.7.15 answers one opened again within its hour, with the e-mail already confirmed, as it answered the first time: it sends the holder on, with no error, and the screen tells a used link from a confirmation by that error. The before-hook of `/verify-email` only swaps the token for one Better Auth refuses, when the token is good and its account's e-mail is already confirmed, and leaves the refusal to Better Auth. It answers nothing itself, because the hooks before it run before the route's check of the return address, so a redirect of its own would lead to any domain the link named. A token that is not good, or that changes an e-mail (whose route is off), goes on as it came, and nothing is read for it. Tests: the `plugins` line above.
- **`minPasswordLength` reads `holderPasswordMinLength`** (`src/domain/auth`), the value below which the sign-up form's strength indicator says "muito curta". The form and the server then name one limit. Tests: the `minPasswordLength` line above.
- **`disableOriginCheck: false` keeps the origin check on in every environment.** Better Auth checks the request's origin and every return address it is sent, but by default skips both when the process runs as a test. Without the option, the database tests would never see a sign-in refused for returning to another domain (A2.9a), as they would never meet the rate limit without `enabled: true`. Test: `sign-in.db.test.ts`, "a sign-in with a return address (A2.9a)".
- **The password reset request has a plugin of the app's own, `passwordResetRequest`.** Before: a request without `redirectTo` gets 400 `RESET_DESTINATION_REQUIRED` before anything is read, the same with or without an account (A3.5), because its link would end on Better Auth's own error page, which is disabled (A4.17). After: each request Better Auth answers well records `password_reset_requested`, with the account when the e-mail has one and never the e-mail (A5.1); a refused one records nothing. A failed record goes to the log, and the request keeps its answer, since the link has left already. Tests: `password-reset.db.test.ts`, "the destination of a password reset request", "the security log of a password reset (A5.1)" and "still answers the request as any other, sends the link, and logs the failure without the IP, the user agent or the e-mail".
- **`afterPasswordReset`, the completion's callback, never throws.** It runs once Better Auth's transaction has committed: it revokes the sessions again (next bullet), counts the account's failed sign-ins from zero again (the lockout's bullet below), marks an unverified e-mail as verified, since the link proves the holder gets that address's e-mail (A3.13), and records `password_reset_completed`. The mark goes through Better Auth's internal adapter, never a write of the app's own. The password has changed by then, so an error would report a failure that did not happen: each failed step is logged by name and code, the count from zero included, and a failed mark leaves the verification pending. Tests: `password-reset.db.test.ts`, "of an account whose e-mail is not verified (A3.13)" (its "whose mark fails" included), "a password reset whose revocation after its commit fails" and "still completes the reset with the new password in force, and logs the failure without the IP, the user agent or the e-mail"; `sign-in-lockout.db.test.ts`, "a password reset whose count of the failed sign-ins from zero fails".
- **A sign-in with the old password can cross the reset, so both sides close the window (A3.6).** Better Auth's sign-in reads the password, checks it and only then writes the session, while the completion revokes the sessions and saves the new password in one transaction. A session written after that revocation would survive. So the completion revokes the sessions again after the commit (`afterPasswordReset`), and the sign-in checks the password it was sent again once the session exists, against the account's current one (`afterSignIn`): when it no longer opens the account, the session and its cookie go and the answer is a wrong password's, and the refusal counts as a failure in a row for the lockout (`sign-in-lockout.db.test.ts`, "a sign-in with the old password, refused after a password reset that crossed it"). Each side alone leaves a window. A second check that itself fails answers `SIGN_IN_FAILED` with no session. The cost is one password verification and one query on each successful sign-in. Tests: `password-reset.db.test.ts`, "loses its session when it writes it while the reset's transaction is still open" and "is refused as a wrong password when it writes its session after the reset has ended, and keeps no session"; `sign-in.db.test.ts`, "a sign-in whose second check of the password fails". `src/test/db/write-gate.ts` holds one write in the database, so a test crosses two requests in the order it picks.
- **The lockout of an account after failed sign-ins in a row is the app's own plugin, `signInLockout`** (RF-AUT-05, `sign-in-lockout.ts`).
  - Its before-hook reads the account's counter by the e-mail, before Better Auth reads the account, and refuses a locked account with 429 and the code `ACCOUNT_LOCKED`, without checking any password (A2.16, NF-7). The answer carries no rate-limit wait header (`x-retry-after`), so the app's handler records no `rate_limited` for it.
  - The sign-in's after-hook (`afterSignIn`) counts the failure in one statement, which adds the failure and returns the count (A2.18). The failure that starts a lock records `account_locked` with the lock's level, its minutes. A sign-in that succeeds counts from zero again, and so does a password reset, after its commit (A2.17).
  - The cost is two more queries on each sign-in that succeeds, the lock's read and the clearing, which is why NF-2 pins 11.

  Tests: the lockout's, in the `hooks` line above.
- **A hook recognizes a refusal with `isAPIError`** (exported by `better-auth/api`). A body that fails validation is refused with the router's own `ValidationError`, which `instanceof APIError` does not recognize. Test: `password-reset.db.test.ts`, "gains nothing for a request the reset refuses", which sends an invalid e-mail.
- **`rateLimit.enabled: true`.** The default is off in development, so tests and local runs would never meet the real limits.
- **`storage: 'database'`.** Memory storage dies with each serverless instance.
- **The A3.8 rules are stated although Better Auth 1.7.15 gives both routes the same one by default**, from an internal list: 3 requests in 60 s. Stated, the limit stays if an upgrade changes that list. A custom rule under the route's exact name replaces the default. "the rate limit of the requests that send an e-mail (A3.8)" in `rate-limit.db.test.ts` guards the limit, not the declaration: without the app's two rules it stays green, and with a `max` of 4 it goes red.
- **The rate limit names a route by its path without the base path** (`/sign-in/email`, never `/api/auth/sign-in/email`). Its counters are keyed that way, and `customRules` use the same name. Confirmed in 1.7 for sign-in, sign-up, the password-reset request and the verification send. Test: `rate-limit.db.test.ts`, "the names of the routes in the rate limit of Better Auth 1.7 (U9)".
- **Session cookie cache stays off.** With it on, a ban or a revoked session survives until the cache expires; off, it ends on the next request.
- **IP tracking stays on; the session keeps no IP.** Rate limiting reads the client IP from the request (`x-forwarded-for`) on every call and keys the `rateLimit` rows on it. Better Auth 1.7.15 prunes the expired rows itself, but only in passing: in one `deleteMany` of every row older than the longest window of its rules, which a request runs, in the background, only when it renews its own expired counter, and a failure of it reaches the log alone (`better-auth/dist/api/rate-limiter/index.mjs`, lines 82, 116-133 and 174-184). With no such traffic nothing is deleted, so the daily job deletes them: `deleteExpiredRateLimitRows` (`src/data/auth/rate-limit-cleanup.ts`, A2.21) removes the rows whose last request is older than the longest rule window. Test: `rate-limit-cleanup.db.test.ts`, "the cleanup of the rate limit (A2.21)". It is a function of the daily job, which the session gate's second exception covers (SKILL.md, The session gate). `advanced.ipAddress.disableIpTracking` would switch rate limiting off entirely, so it stays unset. The session row never needs the IP, so the `session.create.before` hook drops it. The full IP goes only to the security log (`security_events`, RNF-SEG-15), never to the UI or the application logs. Confirm in R0 that the hook leaves `ip_address` empty and that rate limiting still applies behind Vercel (spec section 10.4, check 3).
- **Every hook that writes to the security log takes the IP as the request sent it.** It reads the header the rate limit reads (`x-forwarded-for`) and splits it the way Better Auth splits it, never through Better Auth's own IP reading: that one cuts an IPv6 address to its /64 and, in development and in tests, swaps a value that is not an IP for the local address, so the log would keep a wrong IP (RNF-SEG-15). The `audit` module validates the value and reduces it to its range. The `auth` module has one reading of the header, which its hooks and its HTTP handler share. Test: `sign-in.db.test.ts`, "keeps the client's IP (A5.11)".
- With the Drizzle adapter's transaction on, `databaseHooks.user.create.after` runs in the sign-up request, after the account's commit and outside its transaction, and does not run when the account write rolls back (confirmed in R0). A failure inside the hook leaves a committed account, so the hook compensates by deleting it, as the sign-up does.
- **Sign-up enumeration is accepted.** With `autoSignIn` on and verification not required at sign-in, signing up with an existing e-mail returns an error. Better Auth hides this only when sign-in waits for verification. RF-AUT-04 requires identical responses only on password reset, which does not reveal accounts.
- **Fields users must not set** (`role`, `banned`, phone verification) are declared with `input: false` whenever they appear in `additionalFields`.
- **Plugins in the MVP:** `admin`, with the staff roles (STAFF.md), the app's own `signUpConfirmation`, `usedConfirmationLink`, `passwordResetRequest`, `passwordDefinition` and `signInLockout`, and `nextCookies`, with `nextCookies` last as the docs require. The app's hooks beyond the two top-level ones come in plugins of its own because `hooks.before` and `hooks.after` take one middleware each, both taken, while a plugin's hooks take a list. MFA arrives post-MVP as the `twoFactor` plugin plus a migration (RF-AUT-08).
- **`generateId`** is the same UUIDv7 generator the rest of the schema uses (skill `data-layer`).

## The app's HTTP handler

The app serves its own handler, which wraps Better Auth's. Better Auth 1.7.15 also exposes its handler as `fetch`, so `auth` replaces both: the alias would skip the wrapper.

```ts
export function servedOverHttp({ handler, $context }: BetterAuthHttp): Handler {
  const logError: LogError = async (message) => {
    (await $context).logger.error(message);
  };
  return async (request) => {
    const route = routeOf(request); // without the base path and trailing slashes
    if (isSocialCallback(route)) return notFound();
    if (sentFromAnotherSite(request) && !opensFromAnEmail(request, route))
      return forbidden();
    let response: Response;
    try {
      response = await handler(request);
    } catch (error) {
      await logError(`An auth request failed: ${loggable(error)}`);
      return new Response(null, {
        status: 500,
        statusText: "Internal Server Error",
      });
    }
    // A server error Better Auth answers itself (see Errors and logs)
    if (response.status >= 500)
      await logError(
        `An auth request to ${routePattern(route)} answered ${response.status}`,
      );
    if (blockedByRateLimit(response))
      await recordRateLimited(request, logError);
    return response;
  };
}

function sentFromAnotherSite(request: Request) {
  return request.headers.get("sec-fetch-site") === "cross-site";
}

function opensFromAnEmail(request: Request, route: string) {
  return (
    request.method === "GET" &&
    request.headers.get("sec-fetch-dest") === "document" &&
    (route === "/verify-email" || /^\/reset-password\/[^/]+$/.test(route))
  );
}
```

- **The rate limit's block is recorded here.** The rate limit refuses a request in the router, before any hook runs, so the wrapper writes the `rate_limited` event, with the route and the IP as the request sent them. Tests: `rate-limit.db.test.ts`, "the security log of a request the rate limit blocks (A5.1, A5.2)" and "a request the rate limit blocks, when its security log write fails".
- **The social sign-in's return answers 404 here.** Its path, `/callback/:id`, has a variable segment, and `disabledPaths` compares exact paths. Test: `routes.db.test.ts`, "the social sign-in's return answers 404 to %s %s".
- **A request that a page of another site makes the browser send is refused with 403, before the rate limit, whatever its method.** The rate limit counts a request by its route before Better Auth checks its origin or its body. Another site could make its visitors' browsers send sign-ins or sign-ups, as a form or an image: each would count on the IP they share, such as a school's network, and the real sign-ins from that IP would get 429 for a minute, again and again, with one more block in the security log each minute. The browser marks such a request with `Sec-Fetch-Site: cross-site`, and the page cannot change the mark.
  - **Exception: the links of an e-mail.** A webmail opens them from another site, so the e-mail verification and the password reset's link pass when the browser opens them as the page in the tab. Loaded as an image or in a frame they are refused too, because the verification has a counter per IP that another site could spend.
  - Requests from the app's own pages and from a subdomain of the same site go on, and so do requests without the mark: a server's, a command-line tool's, an old browser's.
  - **The mark, not the origin:** Better Auth compares the origin with the trusted origins only after the rate limit, and comparing it earlier would need a second list of origins.

  Test: `rate-limit.db.test.ts`, "a request a page of another site makes the browser send".

## Errors and logs

```ts
basePath: authBasePath,
onAPIError: { throw: true },
logger: { log: printAuthLog },
```

```ts
export function printAuthLog(
  level: LogLevel,
  message: unknown,
  ...values: unknown[]
) {
  const text = typeof message === "string" ? message : loggable(message);
  const errors = values.filter((value) => value instanceof Error);
  printLog(
    level,
    "Better Auth",
    [text].concat(errors.map(loggable)).join(": "),
  );
}
```

- **An unexpected error leaves the router without being printed by it, and Better Auth's logger goes through a filter.** Better Auth's router and the route library under it print the whole error, and the error of a failed query carries its values: e-mail, name, password hash, token, IP. With `onAPIError.throw`, the app's handler logs only the error's name and code and answers 500. Better Auth's logger prints each error it catches the same way, so `logger.log` keeps each one to its name and code, and leaves out the other values that come with the message (RNF-OBS-01). Tests: `sign-up.db.test.ts`, "a sign-up whose login identity write fails" (the handler's line) and "a sign-up whose user write fails" (the logger's line); `sign-in.db.test.ts`, "logs the failure without the session's token (RNF-OBS-01)".
- **The log of a server error names the route by its pattern, never by the path as received.** With `onAPIError.throw` on, the router no longer logs a server error that Better Auth answers itself, so the app's handler logs a line with the status and the route; without it, a failure such as the session read's would reach the user as a 500 that no line names. The route goes through `routePattern`, because the path of the password reset's link carries the token, and a route outside its list is logged as `other`. No test shows that this line names the pattern rather than the path: `routes.db.test.ts`, "is logged with the status and the route (RNF-OBS-01)", uses `/get-session`, whose pattern is the path itself. What `routePattern` returns is covered through the security log, a token's segment and a route outside the list included: `src/data/audit/security-events.db.test.ts`, "whose route keeps %s". With the real Better Auth, that line has no real path to the password reset's link: a failure on `/reset-password/:token` reaches the handler as a thrown error, whose line names no route. `password-reset.db.test.ts`, "answers a server error, and the log never carries the link's token (RNF-OBS-01)", shows that the token stays out of the log.
- **The base path is explicit** because the app's handler strips it to get the route that the rate limit and the security log use. Test: `rate-limit.db.test.ts`, "of a sign-in spelled with a trailing slash names the sign-in's route".

## E-mail

```ts
export const verificationLinkLifetime = { seconds: 60 * 60, text: "1 hora" };
export const passwordResetLinkLifetime = {
  seconds: 60 * 30,
  text: "30 minutos",
};

function startSending(
  kind: "verification" | "password reset" | "invite",
  email: Email,
) {
  void (async () => {
    try {
      await mailer.send(email);
    } catch (error) {
      printLog(
        "error",
        "Mailer",
        `Sending the ${kind} e-mail failed: ${loggable(error)}`,
      );
    }
  })();
}

// sendPasswordResetEmail does the same, with its own words and lifetime
export async function sendVerificationEmail({ user, url }: LinkEmailData) {
  startSending("verification", {
    to: user.email,
    subject: "Confirme o seu e-mail",
    text: `Abra o link para confirmar o seu e-mail. O link vale por ${verificationLinkLifetime.text}.\n\n${url}\n`,
  });
}
```

- **A callback starts the send, does not wait for it, and handles its failure.** Both callbacks call one function of the `auth` module, which logs a failed send as an error with the failure's name and code only. The message stays out, as a provider's can name the recipient (RNF-OBS-01). A bare `void mailer.send(...)` would leave a failed send as a rejection nobody handles, against A3.9: the failure goes to the log, and the request does not break. Tests: `email-delivery.db.test.ts`, "the response of a request that sends an e-mail (A3.7, NF-4)" and "a request whose e-mail fails to send (A3.9)"; the adapter's `after()`: `src/infra/mailer/mailer.test.ts`, "the file adapter holds the send in after(), and the message reaches the mailbox only when Next runs it".
- **Both links' lifetimes are explicit, next to the words the message says them in:** 1 hour for the verification, 30 minutes for the password reset. A message then never names a time its link does not have (A3.10). Tests: `email-verification.db.test.ts`, "still confirms the e-mail 59 minutes later" and "no longer confirms it 61 minutes later, and sends the holder to a page of the app with the error"; `email-delivery.db.test.ts`, "the password reset e-mail names the 30 minutes its link really lasts".
- **The invite's link is a password reset's, in an e-mail of its own** (A4.16): the subject "Convite para a equipe", the link, its 30 minutes and the way once it expires, "Esqueci minha senha" with the invited e-mail, which the person never typed. Test: `password-definition.db.test.ts`, "the invite's e-mail (A4.16)".
- **The invite's send marks its own call.** Better Auth 1.7.15 hands the e-mail callback only the user, the link, its token and the request, with nothing that says an invite asked (`better-auth/dist/api/routes/password.mjs`). So `sendInviteLink` makes its call inside `asInviteSend`, an `AsyncLocalStorage` of `emails.ts` that `sendPasswordResetEmail` reads. The mark stays on the server: one carried by the request, such as `redirectTo`, would let a public request choose the invite's text.
- **`requireEmailVerification: false` is explicit.** RF-AUT-02: the confirmed e-mail gates a child profile, not the sign-in, and the config states that choice instead of leaving it to the library's default. Test: `email-verification.db.test.ts`, "a sign-in with an e-mail not yet confirmed (A3.4)".

## The sign-up's confirmation

`emailVerification.sendOnSignUp` stays `false`, and the app's own plugin sends the confirmation from an after-hook of `/sign-up/email`:

```ts
export const signUpConfirmation = {
  id: "sign-up-confirmation",
  hooks: {
    after: [
      {
        matcher: (ctx) => ctx.path === "/sign-up/email",
        handler: createAuthMiddleware(async (ctx) => {
          const signedUp = ctx.context.newSession;
          // A sign-up whose holder's profile fails has created its session already, and answers an error (A2.13)
          if (!signedUp || ctx.context.returned instanceof APIError) return;
          await sendVerificationEmailFn(ctx, signedUp.user);
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
```

- **The sign-up's e-mail leaves after the commit and after the holder's profile hook.** In the installed version, Better Auth's own send on sign-up starts inside the user's transaction, before the holder's profile and consents are written, so a sign-up that then failed would send a link to an account that does not exist, against the rule of skill `data-layer` that an e-mail leaves after the commit. The after-hook sends only when the sign-up answered well, with the Better Auth function that makes the same link; a refused or failed sign-up sends nothing. Tests: `email-verification.db.test.ts`, "the confirmation e-mail of a sign-up (A3.1)" and "a sign-up that does not end well (A3.1)".

## The private area's session

- **Without "Lembrar de mim", the session ends 24 h after the sign-in and is never renewed.** Better Auth 1.7.15 sets that expiry when it creates the session (`dist/db/internal-adapter.mjs:283`), and its session read returns before any renewal (`dist/api/routes/session.mjs:170`). The cookie has no `Max-Age` nor `Expires`. The user confirmed the behaviour on 2026-11-26 (ASSUMPTION 6 of #16). The 7 days and the daily renewal of `session` apply to a remembered session. Test: `sign-in.db.test.ts`, "read later in its day keeps its expiry, and its cookie stays one that ends when the browser closes", under "without 'Lembrar de mim', the session".
- **The session gate reads without renewing** (`disableRefresh`). A page rendered on the server sets no cookie, so a renewal there would move the expiry in the database while the browser kept the old cookie, and use up the day's renewal. Test: `session.db.test.ts`, "leaves a session due for renewal as it is, for the HTTP read that renews its cookie too".
- **The private area's layout reads the session in the browser, over Better Auth's HTTP** (`SessionRenewal`). That read renews a remembered session and its cookie (A2.7), and the pages of the area's route group, `(app)`, inherit it. It runs once per load of the private area, when the layout mounts: a client-side navigation between two private pages keeps the layout mounted and does not read again. The `(app)` group has a single page; **the ticket that adds a second one revisits this read.** The backoffice has a group of its own, `(restricted)`, which does not run it: a staff session lasts at most 12 hours (STAFF.md), less than the day after which a renewal comes. Tests: `sign-in.db.test.ts`, "is renewed for 7 more days by a use a day later, and so is its cookie"; `e2e/user.spec.ts`, "opening the user's page has the client read the session over Better Auth's HTTP".
- **The edge keeps the requested path in `retorno`, and each new private page joins the `matcher` of `proxy.ts`.** The sign-in returns to that path (A2.9). The matcher lists each private page, and the whole backoffice as `/backoffice/:path*`, so a page left out gets no redirect at the edge. Tests: `e2e/sign-in.spec.ts`, "a visitor who asks for the user's page is taken to the sign-in, and returns to the page once signed in (A2.9)"; `e2e/backoffice.spec.ts`, "a visitor who asks for the backoffice gets the edge's redirect to the sign-in, which keeps the path (A4.7)"; `src/domain/auth/return-path.test.ts`, "the sign-in that keeps the requested path (A2.9)". They cover the pages that exist; no test notices a new page missing from the matcher.

## The sign-up's checkboxes in the browser client

The adult declaration and the acceptance are not fields of the user, so the types of Better Auth's client do not know them. The sign-up sends them in the request's body through the call's `fetchOptions.body`, which the client merges into the body, and the server's before-hook validates them. Tests: `e2e/sign-up.spec.ts`, "a holder who signs up through the form lands on their user's page, and asks there for another confirmation link, each one announced (A3.3)" (both reach the server, or the sign-up would be refused) and "is refused with what to do, linked to its field (A2.3)"; `sign-up.db.test.ts`, "a sign-up without the adult declaration or the acceptance (A2.3)".

## Schema generation

Generate the Better Auth tables with the CLI (`npx auth@latest generate --adapter drizzle --dialect postgresql`; older docs call the package `@better-auth/cli`). Write the output to `src/data/db/schema/auth.ts`, then follow the migration steps of skill `data-layer`. Better Auth's `validateSchema`, on by default outside production, reports any drift between that file and what the library writes.

- Declare every Better Auth table with the shared `app` schema object (`app.table(...)`), never in the default schema. That declaration is what puts the tables in `app` at runtime: the adapter uses the schema object it receives.
- Keep `schemaName: 'app'` in the adapter, so the CLI generates the tables in `app` when the schema is regenerated. On its own, the option moves no table: in 1.7, only the CLI's schema generator reads it.
