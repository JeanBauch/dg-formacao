# Sign-in: the lockout and the after-hook

Read before changing `signInLockout`, `afterSignIn`, the security log of a sign-in or the checks of the staff sign-in. The option excerpt is in [CONFIG.md](CONFIG.md); how a sign-in meets a password reset is in [PASSWORD-RESET.md](PASSWORD-RESET.md). Test files are in `src/data/auth/` unless a path says otherwise.

Covered by:

- `hooks` (`afterSignIn`) and `signInLockout`: `sign-in.db.test.ts`, "the security log of a sign-in (A5.1)", "a sign-in whose second check of the password fails", "sends the database the same 11 statements, whatever sessions, events and failed sign-ins the account already has" (NF-2) and "from a browser that holds a session's cookie, sends two statements more: that session read by its token, then deleted"; `password-reset.db.test.ts`, "is refused as a wrong password when it writes its session after the reset has ended, and keeps no session"; `sign-in-lockout.db.test.ts`, "the lockout of an account after failed sign-ins in a row (A2.15)", "the security log of a lockout (A5.1)", "the failed sign-ins of an account, counted again from zero (A2.17)", "a sign-in with the old password, refused after a password reset that crossed it", "failed sign-ins of one account at the same time (A2.18)", "a sign-in to a locked account (A2.16)", "the work of a sign-in to a locked account (NF-7)", "a sign-in whose update of the failed sign-ins fails", "a sign-in whose read of the lockout fails" and "a password reset whose count of the failed sign-ins from zero fails"; for the staff sign-in, `staff-sign-in.db.test.ts`, "a staff sign-in with the right password, of fewer than 12 characters (A4.11, U8)", "the security log of a staff sign-in (A4.13, A4.11)" and "a staff sign-in refused for a password of fewer than 12 characters, and the lockout (A4.11, A2.15)".

## Reasons

- **The lockout of an account after failed sign-ins in a row is the app's own plugin, `signInLockout`** (RF-AUT-05, `sign-in-lockout.ts`).
  - Its before-hook reads the account's counter by the e-mail, before Better Auth reads the account, and refuses a locked account with 429 and the code `ACCOUNT_LOCKED`, without checking any password (A2.16, NF-7). The answer carries no rate-limit wait header (`x-retry-after`), so the app's handler records no `rate_limited` for it. Superseded by #59 (B7.1 to B7.3); see the Unverified section below. Until that ticket merges, the ticket wins over this bullet.
  - The sign-in's after-hook (`afterSignIn`) counts the failure in one statement, which adds the failure and returns the count (A2.18). The failure that starts a lock records `account_locked` with the lock's level, its minutes. A sign-in that succeeds counts from zero again, and so does a password reset, after its commit (A2.17).
  - The cost is two more queries on each sign-in that succeeds, the lock's read and the clearing, which is why NF-2 pins 11.

  Tests: the lockout's, in the list above.

## Unverified: decided in #59, not in the code yet

No code or test backs these rules yet: spec #59 decided them (B7.1 to B7.3), and the tickets of the B7 group bring them into the code. They replace the lockout bullet above (A2.16, NF-7, A5.1 and A5.13 of spec #3) once that ticket merges; until then the ticket wins over this section.

- **The answer to a sign-in on a locked account is a wrong password's.** It is the error Better Auth 1.7.15 returns for an e-mail with no account, `INVALID_EMAIL_OR_PASSWORD` with status 401, with no code or text of its own (B7.1, B7.2). The lockout's own text leaves the interface: the sign-in screen shows the wrong-password text, and the 429 text of the rate limit stays.
- **No password is verified while the account is locked, and exactly one hash is made per attempt.** The hash of the submitted password is thrown away, so the work equals what Better Auth does for an e-mail with no account (B7.2). This replaces NF-7 of spec #3 (zero verifications).
- **The refused attempt is recorded.** It writes one `sign_in_failed` row in the security log with the new reason `sign_in_locked`, besides the two reasons `invalid_credentials` and `staff_password_too_short`. The attempt adds no failure to the counter and does not extend the lock; the levels, the counter, `account_locked` and A2.17 to A2.19 stay (B7.1).
- **A warning e-mail goes to the account's holder once per sequence of failures** (the failures in a row since the counter was last zero), when the count that the atomic increment returns is 5. Later locks of the same sequence record `account_locked` and send nothing. The warning is inside a daily budget per environment (B7.3, NF-B3).
