import "server-only";
import {
  type AuthContext,
  BASE_ERROR_CODES,
  type BetterAuthPlugin,
} from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { recordSecurityEvent } from "@/data/audit";
import { db } from "@/data/db/client";
import { signInFailures, user } from "@/data/db/schema";
import { isEmailAddress, isSignInLocked } from "@/domain/auth";
import { requesterOf } from "./requester";

// The e-mail and password a sign-in tried. A before-hook runs before Better
// Auth validates the body, so a body without them is left to Better Auth's own
// refusal.
const triedSignIn = z.object({ email: z.string(), password: z.string() });

// Whether Better Auth's sign-in refuses what it was sent before it reads the
// account, with checks of its own: a malformed e-mail, or a password longer
// than the maximum. A wrong password gets that 400 on any account, so the lock
// leaves it to Better Auth, which checks no password and counts no failure.
function refusedBeforeTheAccount(
  email: string,
  password: string,
  { password: passwords }: AuthContext,
) {
  return (
    !isEmailAddress(email) ||
    password.length > passwords.config.maxPasswordLength
  );
}

// The account with this e-mail, found the way the sign-in finds it: Better
// Auth keeps the e-mail in lower case and looks it up so.
function hasEmail(email: string) {
  return eq(user.email, email.toLowerCase());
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

// The lockout's own hook (RF-AUT-05). A sign-in to a locked account is refused
// before Better Auth reads the account, so no password is checked, and it is
// answered as a wrong password is, so the lock does not tell anyone that the
// e-mail has an account (B7.1, B7.2). Its work is what Better Auth does for an
// e-mail without an account: one hash of the password it was sent, thrown
// away, and no check (NF-7 as B7.2 changes it). The attempt is recorded as a
// failed sign-in of the account, counts as no failure and does not extend the
// lock.
export const signInLockout = {
  id: "sign-in-lockout",
  hooks: {
    before: [
      {
        matcher: (ctx) => ctx.path === "/sign-in/email",
        handler: createAuthMiddleware(async (ctx) => {
          const tried = triedSignIn.safeParse(ctx.body);
          if (!tried.success) return;
          const { email, password } = tried.data;
          if (refusedBeforeTheAccount(email, password, ctx.context)) return;
          const failures = await failuresOf(email);
          if (failures === null || !isSignInLocked(failures, new Date()))
            return;
          await ctx.context.password.hash(password);
          await recordSecurityEvent({
            event: "sign_in_failed",
            reason: "sign_in_locked",
            userId: failures.userId,
            route: ctx.path,
            ...requesterOf(ctx.headers ?? ctx.request?.headers),
          });
          throw APIError.from(
            "UNAUTHORIZED",
            BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD,
          );
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

// An account's failed sign-ins in a row, once one more has counted.
type FailedSignIn = { userId: string; failures: number };

// Counts one more failed sign-in in a row for the account with this e-mail,
// and returns the account and its failures in a row now, or null when the
// e-mail has no account. One statement adds the failure and returns the count,
// so failures that arrive at the same time each count (A2.18).
export async function countFailedSignIn(
  email: string,
): Promise<FailedSignIn | null> {
  const at = new Date().toISOString();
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
  return counted ?? null;
}

// Counts the account's failed sign-ins from zero again, once a sign-in
// succeeds or its password is reset: the next lock is the first one (A2.17).
export async function clearFailedSignIns(userId: string) {
  await db.delete(signInFailures).where(eq(signInFailures.userId, userId));
}
