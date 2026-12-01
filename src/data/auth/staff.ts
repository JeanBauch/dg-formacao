import "server-only";
import { headers } from "next/headers";
import { recordSecurityEvent } from "@/data/audit";
import type { SecurityLogRoute } from "@/domain/audit";
import { type Capability, can, isRecentSignIn, isStaff } from "@/domain/auth";
import { auth } from "./auth";
import { loggable } from "./loggable";
import { requesterOf } from "./requester";
import { verifySession } from "./session";

// A backoffice route of the security log's list (A5.13), the only routes the
// staff gate serves. A route the list lacks would be recorded as "other", so
// a misspelt one fails the typecheck instead.
type BackofficeRoute = Extract<
  SecurityLogRoute,
  "/backoffice" | `/backoffice/${string}`
>;

// Records a refusal of an authenticated session in the security log (A5.1),
// with the account, the route and the requester as the request sent itself.
async function recordRefusal(
  userId: string,
  route: BackofficeRoute,
  status: 403 | 404,
) {
  try {
    await recordSecurityEvent({
      event: "access_denied",
      status,
      userId,
      route,
      ...requesterOf(await headers()),
    });
  } catch (error) {
    // The request stays refused: a refusal the log missed is still a refusal.
    // Only the failure's name and code reach the log, as the failed query's
    // values hold the full IP and the user agent, and Next.js would print a
    // thrown error whole (RNF-SEG-15, RNF-OBS-01).
    (await auth.$context).logger.error(
      `Staff gate refusal failed recording its security event: ${loggable(error)}`,
    );
  }
}

// The staff gate (ADR-008, STAFF.md): the session of the request when it is a
// staff session that holds the capability, or why not. Every backoffice page,
// Server Action and Route Handler starts here, with the route it serves, one
// of the security log's list. The answers follow section 4:
// - no session: signed out, which a page answers with the sign-in (A4.7);
// - a staff session more than 12 hours old: reauth, which a page answers with
//   the new sign-in and an action returns as its result (A4.9, A4.10);
// - an account with no staff role: not found, since the backoffice must not
//   seem to exist to it (A4.7);
// - a staff account without the capability: forbidden, since the backoffice
//   is visible to it;
// - for a sensitive action (`fresh`), a session created more than 10 minutes
//   ago: reauth too, as only a new sign-in lets the action go on (A4.4).
// Only the refusals of an authenticated session go to the security log
// (A5.1, A5.5), and signing in again is none. The roles are the account's as
// the database has them now.
export async function requireStaff({
  route,
  capability,
  fresh = false,
}: {
  route: BackofficeRoute;
  capability?: Capability;
  fresh?: boolean;
}) {
  const session = await verifySession();
  if (session === null) return { status: "signed_out" } as const;
  if (session === "reauth") return { status: "reauth" } as const;
  if (!isStaff(session.roles)) {
    await recordRefusal(session.userId, route, 404);
    return { status: "not_found" } as const;
  }
  if (capability !== undefined && !can(session, capability)) {
    await recordRefusal(session.userId, route, 403);
    return { status: "forbidden" } as const;
  }
  if (fresh && !isRecentSignIn(session, new Date()))
    return { status: "reauth" } as const;
  return { status: "allowed", ...session } as const;
}
