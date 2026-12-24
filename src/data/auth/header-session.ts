import "server-only";
import { getSessionCookie } from "better-auth/cookies";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { type HeaderSession, isStaff } from "@/domain/auth";
import { verifySession } from "./session";

// The session as the site's header shows it (C3.2). A request with no session
// cookie is a visitor's, answered before any read of the database (NF-C1), by
// the same check as the edge's (src/proxy.ts). With the cookie, it is the
// session gate's read, which React's cache makes one per render, shared with
// the page's own (NF-C2). A staff session past its 12 hours keeps only
// "Minha conta" and "Sair".
//
// When the database fails the read, the header is the visitor's, so a public
// page still answers (C3.4). The gate has logged the failure by its name and
// code already, without the session's token; what Next.js throws to stop a
// render is no failure, and goes on.
//
// The site's layout starts it outside the header's Suspense, without waiting:
// its first step waits for the request, so nothing of it runs in the static
// shell's prerender.
export async function headerSession(): Promise<HeaderSession> {
  if (!getSessionCookie(await headers())) return "visitor";
  let session: Awaited<ReturnType<typeof verifySession>>;
  try {
    session = await verifySession();
  } catch (error) {
    unstable_rethrow(error);
    return "visitor";
  }
  if (session === null) return "visitor";
  if (session === "reauth") return "signed-in";
  return isStaff(session.roles) ? "staff" : "signed-in";
}
