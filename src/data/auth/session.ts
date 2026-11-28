import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { mustSignInAgain, rolesOf } from "@/domain/auth";
import { auth } from "./auth";
import { loggable } from "./loggable";

// The session of these request headers as Better Auth reads it, without
// renewing it. When the database fails the read, Better Auth throws an error
// whose cause is the failed query, with its values, the session's token among
// them, and Next.js prints a thrown error with its causes. So only the
// failure's name and code reach the log, and the error thrown has no cause
// (RNF-OBS-01).
async function sessionOf(requestHeaders: Headers) {
  try {
    return await auth.api.getSession({
      headers: requestHeaders,
      query: { disableRefresh: true },
    });
  } catch (error) {
    (await auth.$context).logger.error(
      `Reading the session failed: ${loggable(error)}`,
    );
    throw new Error("Reading the session failed");
  }
}

// The session gate (ADR-008): the session of the request's cookie, read from
// the database, or null when there is none or it is no longer valid. Every
// data function, Server Action and Route Handler that serves private data
// starts here, and denies when it gets null. The roles come from the account
// as the database has them now, not as they were when the session began.
// React's cache scopes it to one request, so the components of a page that all
// ask for the session make one read of it (NF-1).
//
// A staff session more than 12 hours old gets "reauth" instead: whoever holds
// it signs in again, a page by sending them to the sign-in marked as a new one
// (`reauthSignInPath`), an action by answering `reauth` (A4.9, A4.10). The
// staff roles are those the account has at this read, so a role given or taken
// back since the sign-in is in force.
//
// The gate reads the session without renewing it. A Server Component cannot
// set the cookie, so a renewal here would move the session's expiry in the
// database while the browser kept the old cookie, and use up the day's renewal.
// The daily renewal (A2.7) happens on the HTTP read of the session, which
// writes the cookie too.
export const verifySession = cache(async () => {
  const found = await sessionOf(await headers());
  if (found === null) return null;
  const session = {
    userId: found.user.id,
    roles: rolesOf(found.user.role),
    emailVerified: found.user.emailVerified,
    sessionId: found.session.id,
    sessionCreatedAt: found.session.createdAt,
  };
  if (mustSignInAgain(session, new Date())) return "reauth" as const;
  return session;
});
