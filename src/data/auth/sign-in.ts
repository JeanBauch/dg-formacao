import "server-only";
import { type AuthContext, BASE_ERROR_CODES } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { z } from "zod";
import { recordSecurityEvent } from "@/data/audit";
import type { SignInFailureReason } from "@/domain/audit";
import {
  isStaff,
  lockStartedBy,
  rolesOf,
  staffPasswordMinLength,
  warnsOfTheLock,
} from "@/domain/auth";
import { telemetry } from "@/infra/telemetry";
import { loggable, logger } from "@/infra/telemetry/logger";
import { sendSignInLockWarning } from "./emails";
import { requesterOf } from "./requester";
import {
  clearFailedSignIns,
  countFailedSignIn,
  lockedAccountOf,
} from "./sign-in-lockout";

// What a sign-in sent, once Better Auth has validated the request.
const signInRequest = z.object({ email: z.string(), password: z.string() });

// The role field the admin plugin adds to the user, which Better Auth's own
// types leave out.
const userWithRole = z.object({ role: z.string().nullish() });

function roleOf(signedInUser: unknown) {
  return userWithRole.parse(signedInUser).role ?? null;
}

// Whether a sign-in was refused for a wrong e-mail or password: Better Auth
// answers both with the same error (A2.10).
function refusedCredentials(returned: unknown) {
  return (
    returned instanceof APIError &&
    returned.body?.code === "INVALID_EMAIL_OR_PASSWORD"
  );
}

// Whether this password opens the account as its login identity has it now,
// checked the way Better Auth's sign-in checks it.
async function opensTheAccountNow(
  { internalAdapter, password: passwords }: AuthContext,
  userId: string,
  password: string,
) {
  const identity = await internalAdapter.findCredentialAccount(userId);
  if (!identity?.password) return false;
  return passwords.verify({ hash: identity.password, password });
}

// Runs as Better Auth's `hooks.after`, after each sign-in with e-mail and
// password.
//
// Better Auth's sign-in reads the password, checks it, and only then writes
// the session, so a password reset that commits in between leaves a session
// opened by the old password, which the reset's revocation never saw. Once the
// session exists, the password the sign-in sent is checked again: when it no
// longer opens the account, the session goes and the sign-in is refused as a
// wrong password is (A3.6). A check that still finds the old password ran
// before the reset committed, and the reset deletes the sessions again after
// its commit, this one among them.
//
// Each sign-in counts in the security log (A5.1). A failed one names the
// account when the e-mail has one, and never keeps the e-mail it tried (A5.9).
export const afterSignIn = createAuthMiddleware(async (ctx) => {
  if (ctx.path !== "/sign-in/email") return;
  const created = ctx.context.newSession;
  if (!created && !refusedCredentials(ctx.context.returned)) return;
  const { email, password } = signInRequest.parse(ctx.body);

  // A sign-in leaves one session and one occurrence, or neither (NF-2): on a
  // failure along the way, the session it created goes, and so does the cookie
  // the answer already carries. A session whose deletion fails too expires on
  // its own. Only the failure's name and code reach the log and Sentry:
  // the failed query's values hold the full IP, the user agent and, for a
  // refused sign-in, the e-mail it tried (RNF-SEG-15, RNF-OBS-01).
  const failure = async (event: string, error: unknown) => {
    // A refused sign-in answers 401, which tells nobody, so its failure goes
    // to Sentry from here. With a session created the answer is a 500, and
    // the HTTP handler already makes the one event of it (B4.4).
    if (!created) telemetry.error(event, error);
    else {
      logger.error(event, { error: loggable(error) });
      try {
        await ctx.context.internalAdapter.deleteSession(created.session.token);
      } catch (deletionError) {
        logger.error("sign-in-session-delete-failed", {
          error: loggable(deletionError),
        });
      }
      ctx.context.responseHeaders?.delete("set-cookie");
    }
    // No cause, which a log of the error would print whole. A refused sign-in
    // keeps the status of its refusal, as Better Auth answers an after-hook's
    // error with the endpoint's status.
    return APIError.from("INTERNAL_SERVER_ERROR", {
      code: "SIGN_IN_FAILED",
      message: "Não foi possível entrar. Tente de novo.",
    });
  };

  // Why the sign-in is refused, or null when it signs in. Once its session
  // exists, the sign-in is refused when its password no longer opens the
  // account, or when it opens a staff account with fewer than 12 characters:
  // its person sets a new password first (A4.11). That check runs only after
  // the password is verified, so it reveals nothing to whoever does not know
  // it. Either way the session goes, and so does its cookie. A sign-in its
  // account's lock refused had the wrong password's answer from Better Auth,
  // which never found the account (B7.2).
  const locked = created ? null : lockedAccountOf(ctx.context);
  let refusal: SignInFailureReason | null = created
    ? null
    : locked
      ? "sign_in_locked"
      : "invalid_credentials";
  // A staff account by the role the sign-in has just read with the account,
  // so a role changed since is already in force (A4.13). It is read inside the
  // check, so a role it cannot read fails the sign-in like any other step.
  let staff = false;
  if (created) {
    try {
      staff = isStaff(rolesOf(roleOf(created.user)));
      if (!(await opensTheAccountNow(ctx.context, created.user.id, password)))
        refusal = "invalid_credentials";
      else if (staff && password.length < staffPasswordMinLength)
        refusal = "staff_password_too_short";
      if (refusal !== null) {
        await ctx.context.internalAdapter.deleteSession(created.session.token);
        ctx.context.responseHeaders?.delete("set-cookie");
      }
    } catch (error) {
      throw await failure("sign-in-password-recheck-failed", error);
    }
  }
  const signedIn = refusal === null ? created : null;

  // A sign-in that succeeds ends the session its request's cookie carried,
  // staff or not: the browser holds the new session's cookie from then on, so
  // a copy of the old one opens nothing, the staff session past its 12 hours
  // that sent its person here among them (A4.9). A request without a session's
  // cookie sends no statement for it (NF-2). A refused sign-in leaves it.
  try {
    if (signedIn) {
      const carried = await ctx.getSignedCookie(
        ctx.context.authCookies.sessionToken.name,
        ctx.context.secret,
      );
      if (carried) await ctx.context.internalAdapter.deleteSession(carried);
    }
  } catch (error) {
    throw await failure("sign-in-carried-session-end-failed", error);
  }

  // A wrong password counts toward the account's lockout (A2.15), and names
  // the account in the security log when the e-mail has one. A sign-in that
  // succeeds counts the failures from zero again (A2.17). A staff password too
  // short does neither: it was the right one (A4.11). Nor does a sign-in the
  // lock refused: it counts no failure and does not extend the lock (B7.1).
  let failed = null;
  try {
    if (signedIn) await clearFailedSignIns(signedIn.user.id);
    else if (refusal === "invalid_credentials")
      failed = await countFailedSignIn(email);
  } catch (error) {
    throw await failure("sign-in-failed-sign-ins-update-failed", error);
  }

  // The failure that gets the 5th back warns the account's holder, once per
  // sequence of failures, as the count alone decides: before the security
  // log's write, so a write that fails or that the daily cap leaves out still
  // lets the warning go (B7.3, A5.14). The mailer sends it once the response
  // has gone, to the e-mail the count found the account by. A warning whose
  // budget or delivery fails goes to the log and marks the day's event (B4.8);
  // one that cannot be written goes to the log alone. Either way, the sign-in
  // answers as it would without it.
  if (failed && warnsOfTheLock(failed.failures))
    sendSignInLockWarning({
      to: failed.email,
      failedAt: failed.failedAt,
      baseUrl: ctx.context.baseURL,
    });

  try {
    const requester = requesterOf(ctx.headers ?? ctx.request?.headers);
    if (signedIn)
      await recordSecurityEvent({
        event: staff ? "staff_sign_in_succeeded" : "sign_in_succeeded",
        userId: signedIn.user.id,
        route: ctx.path,
        ...requester,
      });
    else if (refusal !== null)
      await recordSecurityEvent({
        event: "sign_in_failed",
        reason: refusal,
        userId: failed?.userId ?? created?.user.id ?? locked,
        route: ctx.path,
        ...requester,
      });
    // Only the failure that starts a lock records it, by the count it got
    // back (A5.1). An attempt refused during the lock counts none.
    const lockMinutes = failed && lockStartedBy(failed.failures);
    if (failed && lockMinutes)
      await recordSecurityEvent({
        event: "account_locked",
        lockMinutes,
        userId: failed.userId,
        route: ctx.path,
        ...requester,
      });
  } catch (error) {
    throw await failure("sign-in-record-failed", error);
  }

  // The endpoint itself succeeded, so Better Auth answers with each error's
  // own status: a staff password too short sends its person to set a new one
  // (A4.11), and any other refusal is a wrong password's answer (A2.10).
  if (refusal === "staff_password_too_short")
    throw APIError.from("FORBIDDEN", {
      code: "STAFF_PASSWORD_TOO_SHORT",
      message: `Defina uma senha nova, com pelo menos ${staffPasswordMinLength} caracteres, em "Esqueci minha senha".`,
    });
  if (created && !signedIn)
    throw APIError.from(
      "UNAUTHORIZED",
      BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD,
    );
});
