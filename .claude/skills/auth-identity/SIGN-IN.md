# Sign-in: the lockout and the after-hook

Read before changing `signInLockout`, `afterSignIn`, the security log of a sign-in or the checks of the staff sign-in. The option excerpt is in [CONFIG.md](CONFIG.md); how a sign-in meets a password reset is in [PASSWORD-RESET.md](PASSWORD-RESET.md). Test files are in `src/data/auth/` unless a path says otherwise.

Covered by:

- `hooks` (`afterSignIn`) and `signInLockout`: `sign-in.db.test.ts`, "the security log of a sign-in (A5.1)", "a sign-in whose second check of the password fails", "sends the database the same 11 statements, whatever sessions, events and failed sign-ins the account already has" (NF-2) and "from a browser that holds a session's cookie, sends two statements more: that session read by its token, then deleted"; `password-reset.db.test.ts`, "is refused as a wrong password when it writes its session after the reset has ended, and keeps no session"; `sign-in-lockout.db.test.ts`, "the lockout of an account after failed sign-ins in a row (A2.15)", "the security log of a lockout (A5.1)", "the failed sign-ins of an account, counted again from zero (A2.17)", "a sign-in with the old password, refused after a password reset that crossed it", "failed sign-ins of one account at the same time (A2.18)", "a sign-in to a locked account (A2.16)", "the work of a sign-in to a locked account (NF-7)", "a sign-in whose update of the failed sign-ins fails", "a sign-in whose read of the lockout fails" and "a password reset whose count of the failed sign-ins from zero fails"; for the staff sign-in, `staff-sign-in.db.test.ts`, "a staff sign-in with the right password, of fewer than 12 characters (A4.11, U8)", "the security log of a staff sign-in (A4.13, A4.11)" and "a staff sign-in refused for a password of fewer than 12 characters, and the lockout (A4.11, A2.15)".

## Reasons

- **The lockout of an account after failed sign-ins in a row is the app's own plugin, `signInLockout`** (RF-AUT-05, `sign-in-lockout.ts`).
  - Its before-hook reads the account's counter by the e-mail, before Better Auth reads the account, and refuses a locked account with 429 and the code `ACCOUNT_LOCKED`, without checking any password (A2.16, NF-7). The answer carries no rate-limit wait header (`x-retry-after`), so the app's handler records no `rate_limited` for it.
  - The sign-in's after-hook (`afterSignIn`) counts the failure in one statement, which adds the failure and returns the count (A2.18). The failure that starts a lock records `account_locked` with the lock's level, its minutes. A sign-in that succeeds counts from zero again, and so does a password reset, after its commit (A2.17).
  - The cost is two more queries on each sign-in that succeeds, the lock's read and the clearing, which is why NF-2 pins 11.

  Tests: the lockout's, in the list above.
