# The app's HTTP handler, errors and logs

Read before changing the handler that wraps Better Auth's (`servedOverHttp`), what it refuses before the rate limit, the `rate_limited` record, or what an auth failure prints to the log. The option excerpt is in [CONFIG.md](CONFIG.md). Test files are in `src/data/auth/` unless a path says otherwise.

## The app's HTTP handler

The app serves its own handler, which wraps Better Auth's. Better Auth 1.7.15 also exposes its handler as `fetch`, so `auth` replaces both: the alias would skip the wrapper.

```ts
export function servedOverHttp({ handler }: BetterAuthHttp): Handler {
  return async (request) => {
    const route = routeOf(request); // without the base path and trailing slashes
    if (isSocialCallback(route)) return notFound();
    if (sentFromAnotherSite(request) && !opensFromAnEmail(request, route))
      return forbidden();
    let response: Response;
    try {
      response = await handler(request);
    } catch (error) {
      telemetry.error("auth-request-failed", error);
      return new Response(null, {
        status: 500,
        statusText: "Internal Server Error",
      });
    }
    // A server error Better Auth answers itself (see Errors and logs)
    if (response.status >= 500) telemetry.error("auth-request-server-error");
    if (blockedByRateLimit(response)) await recordRateLimited(request);
    return response;
  };
}

async function recordRateLimited(request: Request) {
  try {
    await recordSecurityEvent({
      event: "rate_limited",
      userId: null,
      route: routeOf(request),
      ...requesterOf(request.headers),
    });
  } catch (error) {
    // The request stays refused: a refusal the log missed is still a refusal
    telemetry.error("rate-limit-refusal-record-failed", error);
  }
}

function sentFromAnotherSite(request: Request) {
  return request.headers.get("sec-fetch-site") === "cross-site";
}

function opensFromAnEmail(request: Request, route: string) {
  return (
    request.method === "GET" &&
    request.headers.get("sec-fetch-dest") === "document" &&
    (route === "/verify-email" || /^\/reset-password\/[^/]+$/.test(route))
  );
}
```

- **The rate limit's block is recorded here.** The rate limit refuses a request in the router, before any hook runs, so the wrapper writes the `rate_limited` event, with the route and the IP as the request sent them. When that write fails, the request stays refused and the failure goes through `telemetry.error` as `rate-limit-refusal-record-failed`: the log gets the record and Sentry an event, each with the failure's name and code alone (Sentry adds the stack, never the message), as the failed query's values hold the full IP and the user agent (RNF-SEG-15). Tests: `rate-limit.db.test.ts`, "the security log of a request the rate limit blocks (A5.1, A5.2)" and "a request the rate limit blocks, when its security log write fails" > "is still refused with 429, and the failure is logged without the IP or the user agent (RNF-SEG-15)".
- **The social sign-in's return answers 404 here.** Its path, `/callback/:id`, has a variable segment, and `disabledPaths` compares exact paths. Test: `routes.db.test.ts`, "the social sign-in's return answers 404 to %s %s".
- **A request that a page of another site makes the browser send is refused with 403, before the rate limit, whatever its method.** The rate limit counts a request by its route before Better Auth checks its origin or its body. Another site could make its visitors' browsers send sign-ins or sign-ups, as a form or an image: each would count on the IP they share, such as a school's network, and the real sign-ins from that IP would get 429 for a minute, again and again, with one more block in the security log each minute. The browser marks such a request with `Sec-Fetch-Site: cross-site`, and the page cannot change the mark.
  - **Exception: the links of an e-mail.** A webmail opens them from another site, so the e-mail verification and the password reset's link pass when the browser opens them as the page in the tab. Loaded as an image or in a frame they are refused too, because the verification has a counter per IP that another site could spend.
  - Requests from the app's own pages and from a subdomain of the same site go on, and so do requests without the mark: a server's, a command-line tool's, an old browser's.
  - **The mark, not the origin:** Better Auth compares the origin with the trusted origins only after the rate limit, and comparing it earlier would need a second list of origins.

  Test: `rate-limit.db.test.ts`, "a request a page of another site makes the browser send".

## Errors and logs

```ts
basePath: authBasePath,
onAPIError: { throw: true },
logger: { log: printAuthLog },
```

```ts
export function printAuthLog(
  level: LogLevel,
  message: unknown,
  ...values: unknown[]
) {
  const error = [message, ...values].find((value) => value instanceof Error);
  logger[level](
    "better-auth-log",
    error === undefined ? {} : { error: loggable(error) },
  );
}
```

- **Every record goes through the app's logger.** The handler, the hooks and the e-mail sends of the `auth` module never write to the console or to Better Auth's logger: each record is an event of the app's `logger`, with only the keys of its closed list. An unexpected error the code catches goes through the `telemetry` interface (`telemetry.error`), which writes the same record through the `logger` and sends the error to Sentry. The rules, and what a new key needs, are in skill `data-layer`, Logs.
- **An unexpected error leaves the router without being printed by it, and Better Auth's logger goes through a filter.** Better Auth's router and the route library under it print the whole error, and the error of a failed query carries its values: e-mail, name, password hash, token, IP. With `onAPIError.throw`, the app's handler reports the event `auth-request-failed` through `telemetry.error`: the log gets only the error's name and code, Sentry gets the name, the code and the stack, never the message, and the answer is 500. Better Auth's logger hands its own lines the error it caught whole, and its texts interpolate values such as a sign-in's e-mail, so `logger.log` writes each line as the event `better-auth-log`, at the line's level, without Better Auth's text: only an error, in the message or among the values, reaches the record, as `loggable` keeps it (RNF-OBS-01). Tests: `auth-log.test.ts`, "a line of Better Auth's is the better-auth-log event at its level, without Better Auth's text", "an error Better Auth hands its logger becomes the record's error, by its name and code" and "an error handed as the message is the record's error too"; `sign-up.db.test.ts`, "a sign-up whose login identity write fails" (the handler's record) and "a sign-up whose user write fails" (the logger's record); `sign-in.db.test.ts`, "logs the failure without the session's token (RNF-OBS-01)". The event Sentry gets, one and without the e-mail: `unexpected-errors.db.test.ts`, "an unexpected failure of a route sends one event to Sentry (B4.5)" > "a sign-up whose login identity write fails".
- **The record of a server error names neither the route nor the status.** With `onAPIError.throw` on, the router no longer logs a server error that Better Auth answers itself, so the app's handler reports the event `auth-request-server-error` through `telemetry.error`, to the log and, as a message with no failure, to Sentry; without it, a failure such as the session read's would reach the user as a 500 that no record names. The route and the status are no keys of the log's closed list, and the path of the password reset's link carries the token. Test: `routes.db.test.ts`, "a route that answers with a server error" > "is logged as a server error of an auth request, with no route (RNF-OBS-01)"; what Sentry gets of such a message, with no request header, cookie, query, body or IP: `src/infra/telemetry/sentry.test.ts`, "an unexpected error of the server (B4.4)" > "caught while a request is served goes without the request's headers, cookies, query, body or IP". A failure on the password reset's link reaches the handler as a thrown error, logged as `auth-request-failed`: `password-reset.db.test.ts`, "answers a server error, and the log never carries the link's token (RNF-OBS-01)", shows that the token stays out of the log.
- **An expected result sends no event to Sentry.** A validation that fails (400), a request the rate limit refuses (429), a sign-in that fails (401), a request of another site (403), a route the R0 does not use (404), and the staff gate's `not_found`, `forbidden` and `reauth` are answers the app gives on purpose, not errors. Only an unexpected failure goes through `telemetry.error`. Tests: `unexpected-errors.db.test.ts`, "an expected result sends no event to Sentry (B4.5)", with a test for each result listed. The log is another matter: see "Unverified: what Better Auth's own lines send" below.
- **The base path is explicit** because the app's handler strips it to get the route that the rate limit and the security log use. The security log names the route by its pattern (`routePattern`), never by the path as received. Tests: `rate-limit.db.test.ts`, "of a sign-in spelled with a trailing slash names the sign-in's route"; `src/data/audit/security-events.db.test.ts`, "whose route keeps %s".

## Unverified: the trace of a server error

No test backs this yet: the code's comment states it, and no test reads the spans of an auth request.

- **The trace names what the record of a server error leaves out.** With the export on, the record's `trace_id` leads to the request's trace: Next.js's span of the request has the status, but names only the handler's catch-all route, as the request's URL is left out of what is sent; Better Auth's span of the endpoint, when the request reached one, names the endpoint's route pattern. With the export off, nothing names the route. What a test does show is that a record carries the `trace_id` of the active span (`src/infra/telemetry/logger.test.ts`, "a record (B4.2)" > "carries the trace_id of the active span") and that a span's request URL is left out (`src/infra/telemetry/export.test.ts`, "the export (B4.3)" > "a span's request URL is left out of what is sent, whenever it was set").

## Unverified: what Better Auth's own lines send

No test backs the rule below, except where a test is named: it comes from reading the installed Better Auth (1.7.29), and the code of the app only hands each of its lines to `printAuthLog`.

- **The lines of Better Auth's own logger go only to the log, at any level, and never to Sentry.** `printAuthLog` writes each as the event `better-auth-log`, through `logger`, not `telemetry`. So a failure that Better Auth catches and logs itself, and then goes on, leaves a record at level `error` and no event. The sign-out is the example: when reading or deleting the session fails, Better Auth logs "Failed to read session from database" or "Failed to delete session from database" at level `error` and goes on. Test, of the record only: `sign-in.db.test.ts`, "whose session deletion fails" > "logs the failure without the session's token (RNF-OBS-01)".
- **An expected result may still leave a line in the log.** A sign-in that fails (401) makes Better Auth log "User not found", "Password not found" or "Invalid password" at level `warn`, its default, which `printAuthLog` writes as a `better-auth-log` record with no key. No test reads that record. What the tests show is that Sentry gets nothing (see "An expected result sends no event to Sentry" above).
