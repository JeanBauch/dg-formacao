# Staff accounts

Read when a change touches staff roles, invites, staff sessions, sensitive backoffice actions or the admin plugin. Staff are the roles `instructor` and `admin`, kept in the admin plugin's `role` field (comma-separated when an account holds both). Students carry the default role `user`.

## Capabilities

- `can()` in `src/domain` maps roles to the capability keys of section 4 of the spec (`course:create`, `course:update:own`, `course:publish`, `course:review`, `taxonomy:manage`, `user:manage`), as RBAC.md describes. Section 4 also has `course:grant` (grant and revoke access to a restricted course, admin only, RF-ADM-18): `can()` does not have it yet, it comes in R4.
- The admin plugin's HTTP endpoints (`/api/auth/admin/*`) are switched off through `disabledPaths` and answer 404 (CONFIG.md). Staff operations go through Server Actions, which call the plugin's permission check from the server. That call works with the route disabled: in 1.7.15 `disabledPaths` is checked by the HTTP router (`onRequest`, `better-auth/dist/api/index.mjs`) and read elsewhere only by the OpenAPI generator, never by `auth.api`. Test: `src/data/auth/admin-permissions.db.test.ts`, "the admin plugin's permission check, with its HTTP route disabled (A4.18, U11)".
- The plugin's roles and `ac`, built with `createAccessControl` from the plugin's default statements, are in `src/data/auth/admin-access.ts`. The `admin` role gets every statement except the impersonation ones: nobody acts as a student, and many students are minors. `instructor` and `user` get none. The statements are pinned by "the admin plugin's statements, pinned to Better Auth 1.7.29" (same file), so an upgrade that changes them forces a decision. 1.7.16 added `user:set-phone`, and the `admin` role holds it by the same rule.
- **The plugin keeps several roles comma-separated in `role` and honours all of them** (confirmed in 1.7.15, `better-auth/dist/plugins/admin/has-permission.mjs`). Tests: the same file, "the admin plugin's permission check for an account with both staff roles (A4.8, U4)"; for `can()`, `src/domain/auth/permissions.test.ts`. Two caveats:
  - The plugin checks each role on its own. The check passes when one role grants every permission asked, and it never joins the permissions of two roles in one check.
  - It splits the field at the commas without trimming spaces, unlike the app's reading of the roles (`rolesOf`). So the invite (#20) writes both roles without a space: `"instructor,admin"`.

## The staff gate

`requireStaff({ route, capability? })` (`src/data/auth/staff.ts`) takes the route it serves and, when one applies, the capability asked. The route is a backoffice route of the security log's closed list (`src/domain/audit`), which has `/backoffice` and the invite screen, `/backoffice/equipe/convite`; a route outside it fails the typecheck. A new backoffice route joins that list. It answers:

| `status` | When | The security log |
| --- | --- | --- |
| `allowed`, with the session | a staff session that holds the capability, when one was asked | nothing |
| `signed_out` | no session | nothing |
| `reauth` | a staff session more than 12 hours old; or, with `fresh: true`, one created more than 10 minutes ago | nothing |
| `not_found` | an account with no staff role | `access_denied` with 404 |
| `forbidden` | a staff account without the capability | `access_denied` with 403 |

A failed write of the refusal goes through `telemetry.error` as `staff-gate-refusal-record-failed`, one event for each failure, and the request stays refused. Tests: `src/data/auth/staff-gate.db.test.ts`; `unexpected-errors.db.test.ts`, "a failure the app goes on from sends one event to Sentry, and the answer is the same" > "a refusal of the staff gate whose record fails".

**The sensitive-action option, `fresh: true`.** It comes last, after the checks of the role and of the permission: a session created more than 10 minutes ago gets `reauth`, asking for a new sign-in, and nothing goes to the security log, because signing in again is not a refusal. The recent sign-in holds up to the 10th minute inclusive (`isRecentSignIn`, `src/domain/auth/staff-session.ts`); a renewal never moves the session's creation. Tests, in `src/actions/auth/invite-staff.db.test.ts`: "an invite by an admin whose sign-in is more than 10 minutes old (A4.4)", whose "answers reauth a second past the 10 minutes: nothing is written or sent, and nothing is recorded" and "still invites at the 10th minute" are the edges.

The refusal's test also checks that the answer's status is 200 (`e2e/backoffice.spec.ts`, "a holder's answer for the backoffice, as the server sends it, is 200 with noindex and holds no word of the backoffice nor a link into it (A4.7)"). Nothing of the staff goes in the backoffice's static shell: whatever is the staff's stays below the gate, inside the gate's `<Suspense>`.

## Invites (RF-AUT-08)

An admin invites staff through the Server Action `inviteStaff` (`src/actions/auth/invite-staff.ts`), behind the staff gate with `capability: 'user:manage'` and `fresh: true`, a sign-in of the last 10 minutes (above). Its screen is `/backoffice/equipe/convite`. With `reauth`, the screen leads to the staff's new sign-in, which returns to the screen, where the invite goes. E2E, in `e2e/staff-reauth.spec.ts`: "an admin whose sign-in is more than 10 minutes old who invites is sent to sign in again, with nothing written nor sent, and the new sign-in returns to the invite screen, where the invite goes (A4.4)" and "a staff session more than 12 hours old is sent from the backoffice to the new sign-in, which returns there and ends the old session (A4.9)". Staff accounts never sign up; they come from the invite write, and the first admin from the bootstrap below.

### The write and the send

They are two functions of the auth module, and the action calls both, in this order. The seed (#22) calls the write alone, and each staff account of the seed then finishes the invite through the real flow, as the invited person does: a password reset request, the link captured from the fake mailer, the acceptance and the password, from an IP of the account's own (`scripts/db-seed.mts`).

- **The write, `recordStaffInvite`** (`src/data/auth/staff-invite.ts`), does not use the admin plugin's create-user call, which writes outside the transaction and would leave a staff account without an audit row. It writes in one Drizzle transaction: the account with its role and sign-in identity, the owner's profile and the audit row. Of the person's data, the audit row keeps only the role, no name nor e-mail: it outlives the account, and personal data is deleted for real (RN-15).
- **The send, `sendInviteLink`** (`src/data/auth/invite-link.ts`), is a step apart, after the commit: a password-reset link used as the invitation, in an e-mail of its own (EMAIL-LINKS.md, E-mail). A link that fails to be made after the commit goes through `telemetry.error` as `staff-invite-link-send-failed`, one event for each failure, and the invite stays done. Test: `unexpected-errors.db.test.ts`, "a failure the app goes on from sends one event to Sentry, and the answer is the same" > "an invite whose link cannot be made". A link made whose e-mail fails to leave is another failure, the e-mail's (EMAIL-LINKS.md, "E-mail").

The action answers with a `status`: `invited`; `email_taken`, for an e-mail that already has an account, which stays as it was; `invalid`, for an invalid request; or the staff gate's refusal (the table above).

Tests, in `src/actions/auth/invite-staff.db.test.ts`: "an invite by an admin with a recent sign-in (A4.2)", "an invite of an e-mail that already has an account (A4.3)", "an invite whose write fails in the database (A4.5)", "an invite by someone who may not invite (A4.6)" and "an invite whose link Better Auth fails to make".

### The acceptance with the password

The invited person accepts the Terms and the Privacy Policy as they set the password, with the same consent rows as sign-up (no IP). The invite's link is a password reset's, so the rule holds for every account without the acceptance that sets a password by a reset's link, such as the first admin through "Esqueci minha senha". The before-hook of the plugin `passwordDefinition` (PASSWORD-RESET.md) enforces it:

- The acceptance goes in the same request that sets the password, `/reset-password`, as the sign-up's two checkboxes, `adultDeclaration` and `acceptance`. Without them the answer is 400, `ADULT_DECLARATION_REQUIRED` or `ACCEPTANCE_REQUIRED`, and nothing is recorded.
- It is recorded before the password, and only for an account that does not have it yet. A password refused afterwards leaves it recorded.
- When recording it fails, the password does not change.
- **Having the acceptance means having a consent row of one of the sign-up's three documents** (`signUpDocuments`: the adult declaration, the Terms of Use and the Privacy Policy). A row of any other document, such as the guardian declaration of R3, does not count: that account still checks both boxes and gains the three rows. Two checks use this one condition, `acceptanceRowOf`: the link's read (`linkUser`), which decides whether the screen and the hook ask, and the check under the lock, right before the insert (skill `data-layer`, Read-then-write). Today the three rows are always written together. A new version of the Terms (DP-04) does not ask again here.
- "Redefinir senha" (#24) reads what the link asks, the acceptance and the shortest password, through `resetLinkRequirements` (SKILL.md, The session gate), before it shows the form. A link that no longer sets a password goes straight to the screen of an expired link. For a valid link, the screen shows the acceptance's boxes when the account has not given it yet, and says the shortest password of the account.

Tests, in `src/data/auth/password-definition.db.test.ts`: "an invited person who opens the invite's link (A4.14, A4.15)", "an account that has already given the acceptance (A4.15)", "an account whose only consent row is of another document than the sign-up's (A4.15)", "a definition whose acceptance fails to be recorded", "the invite's e-mail (A4.16)" and "what a reset's link asks of the person who opens it", which has the screen's read of that other document, "of an account whose only consent row is of another document than the sign-up's: the acceptance". E2E, in `e2e/staff-invite.spec.ts`: the acceptance (A4.15), "an invited person sees the staff's 12 characters on the invite's link, a shorter password is refused at its field, and the same link then sets one of 12 (A4.19)", and the expired invite's link (A4.16), whose title begins "an invite's link that has expired leads to the screen that points to".

## First admin (bootstrap)

`pnpm db:bootstrap-admin --email <e-mail> --name <name>` runs `scripts/db-bootstrap-admin.mts`, a Node script, like the seed. It calls only the invite write, through `bootstrapFirstAdmin`, with an e-mail and a name and without the send. `bootstrapFirstAdmin` has two callers, the command and the seed (`scripts/db-seed.mts`). The seed calls it only on a database with no admin, where the seed's admin is the first admin; on a database that already has one, that admin invites the seed's staff by the common invite write, `recordStaffInvite`. The write has no HTTP route either way. It makes the account with the admin role, the owner's profile and an audit row whose actor is the new account and whose action is bootstrap. It refuses, writing nothing, when an admin already exists or the e-mail already has an account. A refusal exits with an error code, and the command never prints the e-mail. It reads the same configuration as the app. It has no HTTP route. The person finishes through "Esqueci minha senha", the acceptance and a password of 12 characters or more. Tests, in `src/data/auth/first-admin.db.test.ts`: "the bootstrap of the first admin, on a database without an admin (A4.20)" and "the bootstrap refused (A4.21)".

### The seed's staff (A1.8)

Tests, in `src/data/db/seed.db.test.ts`. The group "the seed of the staff (A1.8)" has: the real flow up to the sign-in ("finishes each invite with the acceptance and a password that signs in through the real route, with the account's roles"); the invite without the send, with the audit row of each account ("creates each staff account through the invite write alone…"); the second run asking nothing new ("run twice, leaves the finished staff as they were…"); the interrupted run ("finishes the staff an earlier run left invited and not finished…"); the database that already has an admin ("on a database that already has an admin of its own, creates the staff too…"); the database whose own staff has no admin ("…makes the seed's admin the first admin: no one without the admin role invites"); and a staff e-mail held by an account without the roles the seed gives it, with or without the e-mail confirmed or with another role ("fails when a user … holds the seed … e-mail, and changes nothing of that user"): the seed fails with a safe message, changes nothing of that account and never records it as the author of an invite. The group "the seed (A1.8)" has the IP of each account ("counts each account's requests under that account's own IP, for the rate limit") and the refusal of this machine under another name, before any account is written ("refuses this machine under another name before it writes any account, the holder's or the staff's").

## Staff session rules

These are the MVP's protections in place of MFA (RF-AUT-08). `requireStaff` enforces them on every call (the `fresh` rule is the option read above):

- **Session age at most 12 hours,** counted from `sessionCreatedAt`. An older session redirects to sign-in with `reauth=1`. Every sign-in that succeeds ends the session its request's cookie carried, staff or not, so the new sign-in ends the old session; a refused sign-in leaves it. A page redirects (`reauthSignInPath`, which keeps the path to return to), and an action returns `reauth` as its result. The limit lives in the session gate, which reads the role from the database on each read, and there are no session hooks. A session renewed in the database keeps its age, with or without "remember me". Tests: `session.db.test.ts`, "the session gate and a staff session's 12 hours (A4.9, A4.10)"; `sign-in.db.test.ts`, "a sign-in from a browser that holds a session's cookie (A4.9)".
- **`fresh: true` for sensitive actions:** inviting or suspending an account, changing a role, approving or archiving a course, and granting or revoking access to a restricted course (R4). The session must have been created within the last 10 minutes. Otherwise the action returns `{ status: 'reauth' }` and the UI sends the user to sign in again, then back to the action.
- **Roles are read from the database on every call.** The session cookie cache is off, so a demotion takes effect on the next request (RBAC.md).

## Staff passwords

Staff passwords have at least 12 characters. On a reset's completion, the before-hook of the app's own plugin `passwordDefinition` (`src/data/auth/password-definition.ts`, PASSWORD-RESET.md) finds the account by the link's token, taken from the body or, without one there, from the address, as Better Auth takes it. A shorter password of a staff account gets 400 with the code `PASSWORD_TOO_SHORT_FOR_STAFF`: the password does not change, and the link stays valid until it expires. Tests: `src/data/auth/password-definition.db.test.ts`, "the password a staff account sets by a reset's link (A4.19)" and "a definition that sends the link's token in the address". The sign-in check below stays as the second barrier.

The sign-in check is in `afterSignIn` (`sign-in.ts`), the after-hook of `/sign-in/email`. It checks the length of the submitted password once the password has been verified, so it reveals nothing to someone who does not know the password, and it covers every path that can set a password. A staff account whose right password has fewer than 12 characters gets:

- 403 with the code `STAFF_PASSWORD_TOO_SHORT` and the message that sends them to set a new password in "Esqueci minha senha";
- no session: the hook deletes the one that sign-in has just created and drops the `set-cookie` the answer already carries (confirmed in #11, commit 80dc97e, and again in #18, as U8);
- `sign_in_failed` in the security log, with the reason `staff_password_too_short`;
- no change to the lockout's counter (SIGN-IN.md): the password was right.

Tests: `staff-sign-in.db.test.ts`, "a staff sign-in with the right password, of fewer than 12 characters (A4.11, U8)" and "a staff sign-in refused for a password of fewer than 12 characters, and the lockout (A4.11, A2.15)".

## The staff sign-in in the security log

A staff sign-in records `staff_sign_in_succeeded` in place of `sign_in_succeeded`, by the role the sign-in has just read with the account, so a role changed since is already in force (A4.13). Test: `staff-sign-in.db.test.ts`, "the security log of a staff sign-in (A4.13, A4.11)".

## Suspension and audit

- Suspending a student or staff member (RF-ADM-11) uses the admin plugin's ban, which also revokes that account's sessions.
- Every staff write records the actor, action, entity, and the before and after values in `audit_log`, in the same transaction as the change (RF-ADM-10).
- A diff of an action on an account never holds data that identifies the person (name, e-mail, phone): when one of them changes, the row says which field changed, without the values (RNF-OBS-10). A grant or a revocation records only the course's and the account's IDs, never the e-mail typed in the search (RF-ADM-18, R4). `auditDiff` (`src/domain/audit`) does not filter these fields today, and the R4 spec decides where the rule is applied.

## Tests

- Staff accounts come from the tests' helper, `src/test/staff.ts`. `staffUser(role, { password })` makes one fictitious account with the role asked (`instructor`, `admin` or both, in either order) and no session, with the password the test asks for. `signedInStaff(role, { rememberMe })` signs such an account in over HTTP and returns its cookie. Reuse them instead of writing another helper.
- A test of the bootstrap command runs it as the technician does, through `runBootstrap(args, environment)` in `src/test/bootstrap.ts`, which points it at the test database as the app role and resolves with its exit code and everything it printed. Reuse it too.
- An instructor editing another instructor's course is refused, and nothing changes.
- A session older than 12 hours gets `reauth`, and so does a sensitive action on an 11-minute-old session.
- The admin impersonation endpoint is refused for every role.
- Signing in as staff with an 11-character password is rejected and leaves no session behind.
- Each staff write leaves exactly one `audit_log` row, and none when the write fails.
