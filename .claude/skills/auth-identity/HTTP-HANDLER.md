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
      logger.error("auth-request-failed", { error: loggable(error) });
      return new Response(null, {
        status: 500,
        statusText: "Internal Server Error",
      });
    }
    // A server error Better Auth answers itself (see Errors and logs)
    if (response.status >= 500) logger.error("auth-request-server-error");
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
    logger.error("rate-limit-refusal-record-failed", {
      error: loggable(error),
    });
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

- **The rate limit's block is recorded here.** The rate limit refuses a request in the router, before any hook runs, so the wrapper writes the `rate_limited` event, with the route and the IP as the request sent them. When that write fails, the request stays refused and the log gets `rate-limit-refusal-record-failed`, with the failure's name and code alone, as the failed query's values hold the full IP and the user agent (RNF-SEG-15). Tests: `rate-limit.db.test.ts`, "the security log of a request the rate limit blocks (A5.1, A5.2)" and "a request the rate limit blocks, when its security log write fails" > "is still refused with 429, and the failure is logged without the IP or the user agent (RNF-SEG-15)".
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

- **Every record goes through the app's logger.** The handler, the hooks and the e-mail sends of the `auth` module never write to the console or to Better Auth's logger: each record is an event of the app's `logger`, with only the keys of its closed list. The rule, and what a new key needs, is in skill `data-layer`, Logs.
- **An unexpected error leaves the router without being printed by it, and Better Auth's logger goes through a filter.** Better Auth's router and the route library under it print the whole error, and the error of a failed query carries its values: e-mail, name, password hash, token, IP. With `onAPIError.throw`, the app's handler logs the event `auth-request-failed`, with only the error's name and code, and answers 500. Better Auth's logger hands its own lines the error it caught whole, and its texts interpolate values such as a sign-in's e-mail, so `logger.log` writes each line as the event `better-auth-log`, at the line's level, without Better Auth's text: only an error, in the message or among the values, reaches the record, as `loggable` keeps it (RNF-OBS-01). Tests: `auth-log.test.ts`, "a line of Better Auth's is the better-auth-log event at its level, without Better Auth's text", "an error Better Auth hands its logger becomes the record's error, by its name and code" and "an error handed as the message is the record's error too"; `sign-up.db.test.ts`, "a sign-up whose login identity write fails" (the handler's record) and "a sign-up whose user write fails" (the logger's record); `sign-in.db.test.ts`, "logs the failure without the session's token (RNF-OBS-01)".
- **The record of a server error names neither the route nor the status.** With `onAPIError.throw` on, the router no longer logs a server error that Better Auth answers itself, so the app's handler logs the event `auth-request-server-error`; without it, a failure such as the session read's would reach the user as a 500 that no record names. The route and the status are no keys of the log's closed list, and the path of the password reset's link carries the token. Test: `routes.db.test.ts`, "a route that answers with a server error" > "is logged as a server error of an auth request, with no route (RNF-OBS-01)". A failure on the password reset's link reaches the handler as a thrown error, logged as `auth-request-failed`: `password-reset.db.test.ts`, "answers a server error, and the log never carries the link's token (RNF-OBS-01)", shows that the token stays out of the log.
- **The base path is explicit** because the app's handler strips it to get the route that the rate limit and the security log use. The security log names the route by its pattern (`routePattern`), never by the path as received. Tests: `rate-limit.db.test.ts`, "of a sign-in spelled with a trailing slash names the sign-in's route"; `src/data/audit/security-events.db.test.ts`, "whose route keeps %s".

## Unverified: the trace of a server error

No test backs this yet: the code's comment states it, and no test reads the spans of an auth request.

- **The trace names what the record of a server error leaves out.** With the export on, the record's `trace_id` leads to the request's trace: Next.js's span of the request has the status, but names only the handler's catch-all route, as the request's URL is left out of what is sent; Better Auth's span of the endpoint, when the request reached one, names the endpoint's route pattern. With the export off, nothing names the route. What a test does show is that a record carries the `trace_id` of the active span (`src/infra/telemetry/logger.test.ts`, "a record (B4.2)" > "carries the trace_id of the active span") and that a span's request URL is left out (`src/infra/telemetry/export.test.ts`, "the export (B4.3)" > "a span's request URL is left out of what is sent, whenever it was set").
