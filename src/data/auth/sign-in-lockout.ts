import "server-only";
import type { AuthContext, BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { countInDay, warnOnceInDay } from "@/data/daily-counts";
import { db } from "@/data/db/client";
import { signInFailures, user } from "@/data/db/schema";
import { isSignInLocked } from "@/domain/auth";
import { env } from "@/env";

// The account of one sign-in that its lock hid from the sign-in, if any. The
// lockout's hook gives the sign-in one, empty, and fills it once the sign-in
// has looked the account up.
type SignInLock = { userId: string | null };

// The sign-in's request context holds its lock under this name.
const lockKey = "signInLockout";

const contextWithLock = z.object({
  [lockKey]: z.object({ userId: z.string().nullable() }),
});

// The account a sign-in was refused for because of its lock, or null when the
// sign-in reached no locked account. Read once the sign-in has answered.
export function lockedAccountOf(context: object) {
  const read = contextWithLock.safeParse(context);
  return read.success ? read.data[lockKey].userId : null;
}

// An e-mail as its account keeps it: Better Auth keeps the e-mail in lower
// case and looks it up so.
function accountEmailOf(email: string) {
  return email.toLowerCase();
}

// The account with this e-mail, found the way the sign-in finds it.
function hasEmail(email: string) {
  return eq(user.email, accountEmailOf(email));
}

// The account with this e-mail and its failed sign-ins in a row, or null when
// it has none or there is no account.
async function failuresOf(email: string) {
  const [found] = await db
    .select({
      userId: signInFailures.userId,
      failures: signInFailures.failures,
      lastFailedAt: signInFailures.lastFailedAt,
    })
    .from(signInFailures)
    .innerJoin(user, eq(user.id, signInFailures.userId))
    .where(hasEmail(email));
  return found ?? null;
}

// Better Auth's account lookup, for one sign-in: an account in its lock is not
// found, and the lock keeps which account it hid. The lock is read when the
// sign-in looks the account up, by the e-mail it looks up.
function lookupHidingTheLocked(
  { findUserByEmail }: AuthContext["internalAdapter"],
  lock: SignInLock,
): typeof findUserByEmail {
  return async (email, options) => {
    const failures = await failuresOf(email);
    if (failures !== null && isSignInLocked(failures, new Date())) {
      lock.userId = failures.userId;
      return null;
    }
    return findUserByEmail(email, options);
  };
}

// The lockout's own hook (RF-AUT-05). Within one sign-in, Better Auth's own
// lookup does not find an account in its lock, so Better Auth answers that
// sign-in as it answers an e-mail without an account, which is how it answers
// a wrong password: the lock does not tell anyone that the e-mail has an
// account (B7.1, B7.2). Everything Better Auth refuses before it looks the
// account up, the body, the origin, the e-mail and the password's length, it
// still refuses as on any account. The lookup is the sign-in's only step
// between those refusals and the check of the password, so no password is
// checked, and the work is Better Auth's for an e-mail without an account: one
// hash of the password it was sent, thrown away (NF-7 as B7.2 changes it). The
// sign-in's after-hook records the attempt as a failed sign-in of the account
// it hid, counts no failure and does not extend the lock.
export const signInLockout = {
  id: "sign-in-lockout",
  hooks: {
    before: [
      {
        matcher: (ctx) => ctx.path === "/sign-in/email",
        handler: createAuthMiddleware(async (ctx) => {
          const lock: SignInLock = { userId: null };
          const { internalAdapter } = ctx.context;
          // Better Auth merges this into the sign-in's own context, for this
          // request only.
          return {
            context: {
              context: {
                internalAdapter: {
                  ...internalAdapter,
                  findUserByEmail: lookupHidingTheLocked(internalAdapter, lock),
                },
                [lockKey]: lock,
              },
            },
          };
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

// An account's failed sign-ins in a row, once one more has counted, when that
// one failed, and the account's e-mail, as the account keeps it.
type FailedSignIn = {
  userId: string;
  email: string;
  failures: number;
  failedAt: Date;
};

// Counts one more failed sign-in in a row for the account with this e-mail,
// and returns the account, its e-mail, its failures in a row now and when this
// one failed, or null when the e-mail has no account. The e-mail is the one
// the account was found by, so a message to it reaches this account. One
// statement adds the failure and returns the count, so failures that arrive at
// the same time each count (A2.18).
export async function countFailedSignIn(
  email: string,
): Promise<FailedSignIn | null> {
  const failedAt = new Date();
  const at = failedAt.toISOString();
  const [counted] = await db
    .insert(signInFailures)
    .select(
      db
        .select({
          userId: user.id,
          failures: sql<number>`1`.as("failures"),
          lastFailedAt: sql<Date>`${at}::timestamptz`.as("last_failed_at"),
        })
        .from(user)
        .where(hasEmail(email)),
    )
    .onConflictDoUpdate({
      target: signInFailures.userId,
      set: {
        failures: sql`${signInFailures.failures} + 1`,
        lastFailedAt: sql`greatest(${signInFailures.lastFailedAt}, excluded.last_failed_at)`,
      },
    })
    .returning({
      userId: signInFailures.userId,
      failures: signInFailures.failures,
    });
  return counted
    ? { ...counted, email: accountEmailOf(email), failedAt }
    : null;
}

// Takes one warning of a lock from the daily budget of its UTC day, and says
// whether the budget allows it (NF-B3). The count is the database's, one
// statement that adds and returns, so warnings at the same time, from any
// instance, never pass the budget together. A warning the budget refuses is
// not sent, nor kept for later: its sequence of failures stays without a
// warning (SEG-6d). The day's first refusal warns the team, once the day.
export async function takeFromLockWarningsBudget(at: Date) {
  const warnings = await countInDay("sign-in-lock-warnings", at);
  if (warnings <= env.SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET) return true;
  await warnOnceInDay("sign-in-lock-warnings-daily-budget-reached", at);
  return false;
}

// Counts the account's failed sign-ins from zero again, once a sign-in
// succeeds or its password is reset: the next lock is the first one (A2.17).
export async function clearFailedSignIns(userId: string) {
  await db.delete(signInFailures).where(eq(signInFailures.userId, userId));
}
