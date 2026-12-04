# The app's HTTP handler, errors and logs

Read before changing the handler that wraps Better Auth's (`servedOverHttp`), what it refuses before the rate limit, the `rate_limited` record, or what an auth failure prints to the log. The option excerpt is in [CONFIG.md](CONFIG.md). Test files are in `src/data/auth/` unless a path says otherwise.

## The app's HTTP handler

The app serves its own handler, which wraps Better Auth's. Better Auth 1.7.15 also exposes its handler as `fetch`, so `auth` replaces both: the alias would skip the wrapper.

```ts
export function servedOverHttp({ handler, $context }: BetterAuthHttp): Handler {
  const logError: LogError = async (message) => {
    (await $context).logger.error(message);
  };
  return async (request) => {
    const route = routeOf(request); // without the base path and trailing slashes
    if (isSocialCallback(route)) return notFound();
    if (sentFromAnotherSite(request) && !opensFromAnEmail(request, route))
      return forbidden();
    let response: Response;
    try {
      response = await handler(request);
    } catch (error) {
      await logError(`An auth request failed: ${loggable(error)}`);
      return new Response(null, {
        status: 500,
        statusText: "Internal Server Error",
      });
    }
    // A server error Better Auth answers itself (see Errors and logs)
    if (response.status >= 500)
      await logError(
        `An auth request to ${routePattern(route)} answered ${response.status}`,
      );
    if (blockedByRateLimit(response))
      await recordRateLimited(request, logError);
    return response;
  };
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

- **The rate limit's block is recorded here.** The rate limit refuses a request in the router, before any hook runs, so the wrapper writes the `rate_limited` event, with the route and the IP as the request sent them. Tests: `rate-limit.db.test.ts`, "the security log of a request the rate limit blocks (A5.1, A5.2)" and "a request the rate limit blocks, when its security log write fails".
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
  const text = typeof message === "string" ? message : loggable(message);
  const errors = values.filter((value) => value instanceof Error);
  printLog(
    level,
    "Better Auth",
    [text].concat(errors.map(loggable)).join(": "),
  );
}
```

- **An unexpected error leaves the router without being printed by it, and Better Auth's logger goes through a filter.** Better Auth's router and the route library under it print the whole error, and the error of a failed query carries its values: e-mail, name, password hash, token, IP. With `onAPIError.throw`, the app's handler logs only the error's name and code and answers 500. Better Auth's logger prints each error it catches the same way, so `logger.log` keeps each one to its name and code, and leaves out the other values that come with the message (RNF-OBS-01). Tests: `sign-up.db.test.ts`, "a sign-up whose login identity write fails" (the handler's line) and "a sign-up whose user write fails" (the logger's line); `sign-in.db.test.ts`, "logs the failure without the session's token (RNF-OBS-01)".
- **The log of a server error names the route by its pattern, never by the path as received.** With `onAPIError.throw` on, the router no longer logs a server error that Better Auth answers itself, so the app's handler logs a line with the status and the route; without it, a failure such as the session read's would reach the user as a 500 that no line names. The route goes through `routePattern`, because the path of the password reset's link carries the token, and a route outside its list is logged as `other`. No test shows that this line names the pattern rather than the path: `routes.db.test.ts`, "is logged with the status and the route (RNF-OBS-01)", uses `/get-session`, whose pattern is the path itself. What `routePattern` returns is covered through the security log, a token's segment and a route outside the list included: `src/data/audit/security-events.db.test.ts`, "whose route keeps %s". With the real Better Auth, that line has no real path to the password reset's link: a failure on `/reset-password/:token` reaches the handler as a thrown error, whose line names no route. `password-reset.db.test.ts`, "answers a server error, and the log never carries the link's token (RNF-OBS-01)", shows that the token stays out of the log.
- **The base path is explicit** because the app's handler strips it to get the route that the rate limit and the security log use. Test: `rate-limit.db.test.ts`, "of a sign-in spelled with a trailing slash names the sign-in's route".
