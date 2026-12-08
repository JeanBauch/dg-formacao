# Better Auth config

Read before changing `src/data/auth/auth.ts` or any Better Auth option. This file keeps the option excerpt, the tests that cover each option and the reasons that belong to no topic of their own. The topics have files of their own: [PASSWORD-RESET.md](PASSWORD-RESET.md), [SIGN-IN.md](SIGN-IN.md), [EMAIL-LINKS.md](EMAIL-LINKS.md), [HTTP-HANDLER.md](HTTP-HANDLER.md) and [PRIVATE-AREA.md](PRIVATE-AREA.md). Each option carries the reason a doc example will not give you. The excerpts follow the code of `src/data/auth/`, with its comments shortened. Test files are in that folder unless a path says otherwise. In an excerpt, what is not in the code yet appears only as a comment that names the ticket bringing it; a reason may already describe such a piece. The `mailer` interface and the server's adapters live in `src/infra/mailer`.

```ts
// Only in a Vercel preview with its own addresses and a configured one (see Reasons)
function vercelPreviewBaseUrl() {
  if (env.VERCEL_ENV !== "preview") return undefined;
  const allowedHosts = [env.VERCEL_BRANCH_URL, env.VERCEL_URL].filter(
    (host) => host !== undefined,
  );
  const fallback = env.BETTER_AUTH_URL;
  if (allowedHosts.length === 0 || !fallback) return undefined;
  return { allowedHosts, fallback, protocol: "https" as const };
}

const betterAuthInstance = betterAuth({
  basePath: authBasePath, // "/api/auth" (see HTTP-HANDLER.md, Errors and logs)
  baseURL: vercelPreviewBaseUrl(), // B7.7 (see Reasons)
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
    schemaName: "app",
    transaction: true,
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: holderPasswordMinLength, // RF-AUT-01 (see Reasons). Staff need 12: see STAFF.md
    requireEmailVerification: false, // see EMAIL-LINKS.md, E-mail
    resetPasswordTokenExpiresIn: passwordResetLinkLifetime.seconds, // RF-AUT-04
    revokeSessionsOnPasswordReset: true, // A3.6 (see PASSWORD-RESET.md)
    sendResetPassword: sendPasswordResetEmail,
    // Runs once the reset has committed (see PASSWORD-RESET.md)
    onPasswordReset: (reset, request): Promise<void> =>
      afterPasswordReset(betterAuthInstance.$context, reset, request),
  },
  emailVerification: {
    sendOnSignUp: false, // see EMAIL-LINKS.md, The sign-up's confirmation
    expiresIn: verificationLinkLifetime.seconds,
    sendVerificationEmail,
  },
  // Only with "Lembrar de mim" (see PRIVATE-AREA.md)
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
  onAPIError: { throw: true }, // see HTTP-HANDLER.md, Errors and logs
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

const handler = servedOverHttp(betterAuthInstance); // see HTTP-HANDLER.md

export const auth = { ...betterAuthInstance, handler, fetch: handler };
```

Covered by:

- `baseURL`: `vercel-preview-base-url.db.test.ts`, "the base URL of a Vercel preview's links (B7.7)" and "a browser on a Vercel preview's own address"; a preview where it stays unset, `vercel-preview-without-own-addresses.db.test.ts`, "a Vercel preview with no own address answers, and the reset's link points to the project's configured address", and `vercel-preview-without-configured-address.db.test.ts`, "a Vercel preview with no configured address answers a reset asked at another host, its link pointing to the origin reached".
- `database`: `sign-up.db.test.ts`, "Better Auth's tables in the app schema (A2.5)"; `transaction`: "the after-hook of user creation".
- `minPasswordLength`: `sign-up.db.test.ts`, "the password of a sign-up (A2.4)"; the shared value, `src/domain/auth/password-strength.test.ts`, "the strength of a password (A2.4)".
- `session`: `sign-in.db.test.ts`, "a sign-in with the right e-mail and password (A2.7)".
- `rateLimit`: `rate-limit.db.test.ts`, "the rate limit of the sign-in (A2.11)", "the rate limit of the sign-up (A2.11)" and "the rate limit of the requests that send an e-mail (A3.8)".
- `disabledPaths`: `routes.db.test.ts`, "the routes of Better Auth's HTTP handler (A4.17)"; `sign-up-closed.db.test.ts`, "with the public sign-up closed (A2.20)", where "a holder who has an account still resets the password by the e-mail's link" keeps the reset on.
- `hooks`: `sign-up.db.test.ts`, "a sign-up without the adult declaration or the acceptance (A2.3)"; the sign-in's after-hook and the lockout are covered in [SIGN-IN.md](SIGN-IN.md), and the reset's side of the second check of the password in [PASSWORD-RESET.md](PASSWORD-RESET.md).
- `databaseHooks`: `sign-up.db.test.ts`, "a valid sign-up (A2.1)"; `sign-in.db.test.ts`, "the session of a sign-in (A5.4)".
- `advanced`: `sign-up.db.test.ts`, "the user's ID (A2.6)"; for `disableOriginCheck`, `sign-in.db.test.ts`, "a sign-in with a return address (A2.9a)", and `password-reset.db.test.ts`, "gains nothing for a request whose destination is on another domain".
- `plugins`: for the routes the `admin` plugin adds, `routes.db.test.ts`, "that the R0 does not use answer 404, the admin plugin's and the account's own included"; for the roles `admin` is configured with, `admin-permissions.db.test.ts` (STAFF.md); for `passwordResetRequest` and `passwordDefinition`, [PASSWORD-RESET.md](PASSWORD-RESET.md); for `signInLockout`, [SIGN-IN.md](SIGN-IN.md); for `signUpConfirmation` and `usedConfirmationLink`, [EMAIL-LINKS.md](EMAIL-LINKS.md). No test aims at `nextCookies`.
- The options that point to another file are covered there too.

## Reasons

- **Only the R0 routes answer; everything else is in `disabledPaths`.** On: sign-up, sign-in, sign-out and `/get-session`; the password-reset request and completion (including the e-mail link); sending and confirming the e-mail verification. Everything else, the admin plugin's endpoints and the account's own (update user, change password or e-mail, revoke sessions) included, answers 404. A test walks the endpoints the installed version exposes, so a new endpoint after an upgrade breaks it and forces a decision. `disabledPaths` is checked only by the HTTP router, so the plugin's permission check still works when the server calls it (confirmed in 1.7.15, STAFF.md). Test: `admin-permissions.db.test.ts`, "the admin plugin's permission check, with its HTTP route disabled (A4.18, U11)".
- **`SIGNUP_ENABLED=false` also disables sign-up.** `/sign-up/email` joins `disabledPaths`; sign-in, reset, invite and bootstrap keep working. For the bootstrap and the invite with the sign-up closed (A2.20): `sign-up-closed.db.test.ts`, "the bootstrap still makes the first admin, who sets the password by the e-mail's link, signs in and invites".
- **Outside a Vercel preview, the base URL stays out of the config: Better Auth reads `BETTER_AUTH_URL` itself.** The variable is part of the validated configuration (`src/domain/config/env.ts`): required and in https in staging and production; in every environment, the app's origin alone, because Better Auth leaves its base path out of an address that has a path of its own; optional in local and CI. With no `baseURL` option, the HTTP route takes the origin from each request when the variable is missing (1.7.15, `better-auth/dist/auth/base.mjs`). A link the server asks for outside a request, such as the invite's, has only the origin the variable gives. Test: `src/domain/config/env.test.ts`, "the base URL of Better Auth (A2.7)".
- **In a Vercel preview, the base URL is dynamic (B7.7).** A preview answers at two addresses Vercel gives the deployment, the branch's and the deployment's own, and neither is `BETTER_AUTH_URL`. Only in a preview deploy (`VERCEL_ENV` is `preview`), `vercelPreviewBaseUrl` gives Better Auth the list `allowedHosts` with those two addresses, by their exact names and with no wildcard (a wildcard such as `*.vercel.app` would let in another project's address), `BETTER_AUTH_URL` as the fallback and the https protocol.
  - A request that reaches one of those addresses gets links to it; any other host gets links to `BETTER_AUTH_URL`, and so does a link the server asks for outside a request, such as the invite's.
  - The trust in the headers a proxy forwards stays off (Better Auth's advanced option for it is left unset), so the forwarded host (`x-forwarded-host`) is never read: forged, it changes no link.
  - A preview with no own address (a build on the developer's machine with Vercel's configuration) or with no `BETTER_AUTH_URL` (local or ci only) leaves `baseURL` unset, as anywhere else. Better Auth refuses to start with a dynamic base URL that allows no host, and with no fallback it would fail every request at another host and the server's links.

  Tests: the `baseURL` line above.
- **`minPasswordLength` reads `holderPasswordMinLength`** (`src/domain/auth`), the value below which the sign-up form's strength indicator says "muito curta". The form and the server then name one limit. Tests: the `minPasswordLength` line above.
- **`disableOriginCheck: false` keeps the origin check on in every environment.** Better Auth checks the request's origin and every return address it is sent, but by default skips both when the process runs as a test. Without the option, the database tests would never see a sign-in refused for returning to another domain (A2.9a), as they would never meet the rate limit without `enabled: true`. Test: `sign-in.db.test.ts`, "a sign-in with a return address (A2.9a)".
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

## Schema generation

Generate the Better Auth tables with the CLI (`npx auth@latest generate --adapter drizzle --dialect postgresql`; older docs call the package `@better-auth/cli`). Write the output to `src/data/db/schema/auth.ts`, then follow the migration steps of skill `data-layer`. Better Auth's `validateSchema`, on by default outside production, reports any drift between that file and what the library writes.

- Declare every Better Auth table with the shared `app` schema object (`app.table(...)`), never in the default schema. That declaration is what puts the tables in `app` at runtime: the adapter uses the schema object it receives.
- Keep `schemaName: 'app'` in the adapter, so the CLI generates the tables in `app` when the schema is regenerated. On its own, the option moves no table: in 1.7, only the CLI's schema generator reads it.
