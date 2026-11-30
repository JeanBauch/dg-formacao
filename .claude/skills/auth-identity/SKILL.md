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
- `requireActiveProfile()` returns `{ profileId, kind, scope }` for the current session, or redirects to "Quem está assistindo?" (RF-PRF-03).
- `requireStaff({ route, capability? })` is the staff gate: it answers with the allowed session or with why not (STAFF.md).

Every `src/data` function, Server Action and Route Handler that serves private data starts with one of these, save the one read below. **Deny by default:** a missing session, profile or capability, or a `"reauth"`, ends the call before any query runs. `"reauth"` is not `null`, so a caller that checks only for `null` lets it through.

**The exception: a read by a password reset link's token.** `resetLinkRequirements(token)` (`src/data/auth/reset-link.ts`) tells the "Redefinir senha" screen (#24) whether to ask the acceptance and what the shortest password is. Whoever opens the link usually has no session, so the token is the proof, as in Better Auth's own reset routes. A read may skip the session only when both hold:

- it is made by the token of a valid password reset link, neither expired nor used;
- it answers only about what whoever has the link can already do with it: set that account's password.

For an invalid link it answers `null`. Test: `src/data/auth/password-definition.db.test.ts`, "what a reset's link asks of the person who opens it".

## Auth flows go over HTTP

Sign-up, sign-in, password reset and e-mail verification forms use the Better Auth client (`authClient`, which calls `/api/auth/*`). That path applies rate limiting and the CSRF and origin checks. Calls to `auth.api` from server code skip rate limiting, so server code uses `auth.api` only to read the session, to sign out, and for staff operations already behind `requireStaff`.

`proxy.ts` checks only that the session cookie exists (`getSessionCookie`) and redirects to sign-in, keeping the requested path (RF-AUT-07). Authorization happens in the gate.

A password-reset request answers an e-mail with no account exactly as an e-mail with an account, verified or not, and only an account gets a message (RF-AUT-04, confirmed in 1.7.15). Test: `src/data/auth/password-reset.db.test.ts`, "a password reset request (A3.5, U5) > answers an e-mail with no account exactly as an e-mail with an account, verified or not, and only the accounts get a message".

## Branches

- Changing `src/data/auth/auth.ts` or any Better Auth option, adding a private page or changing the private area's layout or `proxy.ts`, or changing the sign-up's call in the browser client: [CONFIG.md](CONFIG.md)
- Profiles, the active profile, the PIN, the child catalog scope, the holder's read-only view: [PROFILES.md](PROFILES.md)
- Staff roles, invites, staff sessions, sensitive actions, admin endpoints: [STAFF.md](STAFF.md)

## Tests

- RBAC.md's three users, plus a child profile of the owner and one staff account per role. The staff accounts come from the tests' helper, `src/test/staff.ts` (STAFF.md, Tests): reuse it.
- Auth flows are tested through HTTP (`/api/auth/*`), the path real users take. That way rate limits and enumeration behaviour are covered.
- E2E suites sign in once per role and reuse the stored state, which keeps them well under the rate limits.

## Unverified (confirm in R0, then delete this section)

- U6: `after()` works inside Better Auth's e-mail callbacks, since they run in the request scope of the route handler. Proven for the confirmation e-mail on the production server (#15) by `e2e/email-confirmation.spec.ts` together with the mailer's unit test (`src/infra/mailer/mailer.test.ts`, "the file adapter holds the send in after(), and the message reaches the mailbox only when Next runs it"), because the E2E alone also passes without the deferral; the password reset's stays with #23.
- U12: Better Auth deletes the expired rate-limit rows in the database. The 1.5 release notes mention the automatic cleanup only for in-memory storage, so read the 1.7.15 code. The daily job deletes them either way (CONFIG.md).
