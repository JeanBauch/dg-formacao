import "server-only";
import { recordSecurityEvent } from "@/data/audit";
import { telemetry } from "@/infra/telemetry";
import { requesterOf } from "./requester";

// Where Better Auth's router serves its routes.
export const authBasePath = "/api/auth";

// The endpoints of Better Auth 1.7.15 and its admin plugin that the R0 does not
// use, which its router answers with 404 (A4.17). The routes the R0 uses stay
// on: sign-up, sign-in, sign-out and the session read; the request and
// completion of a password reset, with the e-mail's link; and sending and
// confirming the e-mail verification. The list names every other endpoint, so
// one that an upgrade adds answers until someone decides where it goes, and the
// test that walks the endpoints breaks.
//
// A disabled path is checked only by the HTTP router: the server still calls
// the admin plugin's endpoints, behind the staff gate (U11).
const unusedRoutes = [
  // Social sign-in and the accounts it links, post-MVP.
  "/sign-in/social",
  "/link-social",
  "/unlink-account",
  "/list-accounts",
  "/account-info",
  "/refresh-token",
  "/get-access-token",
  // The account's own changes: its data, password, e-mail and sessions.
  "/update-user",
  "/update-session",
  "/change-email",
  "/change-password",
  "/verify-password",
  "/delete-user",
  "/delete-user/callback",
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  // The admin plugin, impersonation included (A4.12).
  "/admin/set-role",
  "/admin/get-user",
  "/admin/create-user",
  "/admin/update-user",
  "/admin/list-users",
  "/admin/list-user-sessions",
  "/admin/unban-user",
  "/admin/ban-user",
  "/admin/impersonate-user",
  "/admin/stop-impersonating",
  "/admin/revoke-user-session",
  "/admin/revoke-user-sessions",
  "/admin/remove-user",
  "/admin/set-user-password",
  "/admin/has-permission",
  // Better Auth's own pages.
  "/ok",
  "/error",
];

// The paths Better Auth's router answers with 404. With the public sign-up
// closed, the sign-up joins them (A2.20).
export function disabledPaths({ signUpEnabled }: { signUpEnabled: boolean }) {
  return signUpEnabled ? unusedRoutes : [...unusedRoutes, "/sign-up/email"];
}

// The social sign-in's return (`/callback/:id`), the one unused endpoint with a
// parameter. A disabled path names one path exactly, so this one is refused by
// its prefix, here, and like a disabled path only over HTTP.
function isSocialCallback(route: string) {
  return route.startsWith("/callback/");
}

const notFound = () => new Response("Not Found", { status: 404 });

// Whether a page of another site made the visitor's browser send this request:
// the browser marks it so in `Sec-Fetch-Site`, and the page cannot change the
// mark. A request no browser sent, such as a server's or curl's, has none.
function sentFromAnotherSite(request: Request) {
  return request.headers.get("sec-fetch-site") === "cross-site";
}

// Whether this request is a link of an e-mail opened in the browser's tab,
// which a webmail opens as a navigation from another site: a GET of the e-mail
// verification or of the password reset's link, as the page itself
// (`Sec-Fetch-Dest: document`). Loaded as an image or in a frame, it is not.
function opensFromAnEmail(request: Request, route: string) {
  return (
    request.method === "GET" &&
    request.headers.get("sec-fetch-dest") === "document" &&
    (route === "/verify-email" || /^\/reset-password\/[^/]+$/.test(route))
  );
}

const forbidden = () => new Response("Forbidden", { status: 403 });

// The route of a request as Better Auth's rate limit and disabled paths name
// it: its path without the base path and without trailing slashes, or "/".
function routeOf(request: Request) {
  const pathname = new URL(request.url).pathname.replace(/\/+$/, "");
  const route = pathname.startsWith(`${authBasePath}/`)
    ? pathname.slice(authBasePath.length)
    : pathname;
  return route || "/";
}

// Whether a response is the rate limit's refusal, which Better Auth's router
// answers with 429 and the seconds to wait.
function blockedByRateLimit(response: Response) {
  return response.status === 429 && response.headers.has("x-retry-after");
}

type Handler = (request: Request) => Promise<Response>;

// What this module needs of a Better Auth instance: its HTTP handler.
type BetterAuthHttp = { handler: Handler };

// Records a request the rate limit refused: a rate_limited row with the route
// and the requester as the request sent itself, and no account, since nothing
// of the request was read (A5.1, A5.2).
async function recordRateLimited(request: Request) {
  try {
    await recordSecurityEvent({
      event: "rate_limited",
      userId: null,
      route: routeOf(request),
      ...requesterOf(request.headers),
    });
  } catch (error) {
    // The request stays refused: a refusal the log missed is still a refusal,
    // and an unexpected error, which goes to Sentry too (B4.4). Only the
    // failure's name and code reach either, as the failed query's values hold
    // the full IP and the user agent (RNF-SEG-15).
    telemetry.error("rate-limit-refusal-record-failed", error);
  }
}

// Better Auth's HTTP handler as the app serves it (seam 1): only the routes the
// R0 uses answer (A4.17), and the rate limit's refusals, which its router
// answers before any hook runs, are recorded here.
//
// The rate limit counts a request by its route, whatever its method, before
// Better Auth checks its origin or its body. So a request that a page of
// another site makes its visitors' browsers send is refused here, before the
// rate limit, or that page could use up the counter of their shared IP and
// block their own sign-ins. Only the links of an e-mail open from another site.
export function servedOverHttp({ handler }: BetterAuthHttp): Handler {
  return async (request) => {
    const route = routeOf(request);
    if (isSocialCallback(route)) return notFound();
    if (sentFromAnotherSite(request) && !opensFromAnEmail(request, route))
      return forbidden();
    let response: Response;
    try {
      response = await handler(request);
    } catch (error) {
      // An unexpected failure, a database one among them, leaves Better Auth's
      // router before the router logs it whole (`onAPIError.throw`): its
      // message holds the failed query's values, such as the e-mail, the name,
      // the password hash or a token. Only its name and code reach the log and
      // Sentry, where it goes as an unexpected error, and the answer is the
      // one the router gives it (RNF-OBS-01, B4.4).
      telemetry.error("auth-request-failed", error);
      return new Response(null, {
        status: 500,
        statusText: "Internal Server Error",
      });
    }
    // A server error Better Auth answers itself (an APIError) is no longer
    // logged by its router, which `onAPIError.throw` skips: it goes to the log
    // and, as a message with no failure, to Sentry (B4.4). The record names
    // neither the route nor the status, which are no keys of the log's. With
    // the export on, its trace_id leads to the request's trace: Next.js's span
    // of the request has the status, but names only this handler's catch-all
    // route, its URL being left out of what is sent; Better Auth's span of the
    // endpoint, when the request reached one, names the endpoint's route
    // pattern. With the export off, nothing names the route.
    if (response.status >= 500) telemetry.error("auth-request-server-error");
    if (blockedByRateLimit(response)) await recordRateLimited(request);
    return response;
  };
}
