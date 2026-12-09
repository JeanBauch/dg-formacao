import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";

// What the error reporting of the server and of the browser share (B4.4): the
// options of the SDK, and what of an event may leave the app. No `server-only`:
// the browser's adapter loads it too.

// What the SDK would collect on its own, all of it off (RNF-OBS-01): left
// unset, the SDK collects every category.
const collectNothing = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  stackFrameVariables: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  queues: false,
};

// The SDK's integrations but the console's, whose breadcrumbs would carry
// whatever a line printed.
export function withoutConsole<Integration extends { name: string }>(
  integrations: Integration[],
) {
  return integrations.filter(({ name }) => name !== "Console");
}

const email = /[\w.%+-]+@[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}/gi;
const ipv4 = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g;
// Hexadecimal groups joined by two colons or more, with a digit among them: an
// IPv6 address, and a time such as 12:30:45 too, which is masked with it.
const ipv6 =
  /(?<![\w:])(?=[\da-f:]*\d)(?:[\da-f]{0,4}:){2,7}[\da-f]{0,4}(?![\w:])/gi;

// A text without the e-mails and the IP addresses it held.
function masked(text: string) {
  return text
    .replace(email, "[email]")
    .replace(ipv4, "[ip]")
    .replace(ipv6, "[ip]");
}

// A URL without its query and fragment, and without the token of a password
// reset's link, which goes in its path.
function withoutTokens(url: string) {
  return url
    .replace(/[?#][\s\S]*$/, "")
    .replace(/\/reset-password\/[^/]+/, "/reset-password/[token]");
}

function cleanBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const data = breadcrumb.data && { ...breadcrumb.data };
  for (const key of ["url", "from", "to"]) {
    if (typeof data?.[key] === "string") data[key] = withoutTokens(data[key]);
  }
  return {
    ...breadcrumb,
    ...(breadcrumb.message !== undefined && {
      message: masked(breadcrumb.message),
    }),
    ...(data && { data }),
  };
}

// What of an event may leave the app (B4.4, RNF-OBS-01): no account, no
// cookies, no header but the user agent, no request body and no query; no
// e-mail and no IP address in its texts; and no token in its URLs.
export function withoutPersonalData(event: ErrorEvent): ErrorEvent {
  const request = event.request && {
    method: event.request.method,
    ...(event.request.url !== undefined && {
      url: withoutTokens(event.request.url),
    }),
    ...(event.request.headers?.["User-Agent"] !== undefined && {
      headers: { "User-Agent": event.request.headers["User-Agent"] },
    }),
  };
  return {
    ...event,
    user: undefined,
    ...(request && { request }),
    ...(event.message !== undefined && { message: masked(event.message) }),
    ...(event.transaction !== undefined && {
      transaction: withoutTokens(event.transaction),
    }),
    ...(event.exception?.values && {
      exception: {
        ...event.exception,
        values: event.exception.values.map((value) => ({
          ...value,
          ...(value.value !== undefined && { value: masked(value.value) }),
        })),
      },
    }),
    ...(event.breadcrumbs && {
      breadcrumbs: event.breadcrumbs.map(cleanBreadcrumb),
    }),
  };
}

// The options both sides start the SDK with: the project, the environment and
// the release, nothing collected on the SDK's own, and every event cleaned of
// personal data before it is sent. The inbound filters stay on, as the SDK
// has them by default.
export function errorReportingOptions({
  dsn,
  environment,
  release,
}: {
  dsn: string;
  environment: string;
  release: string;
}) {
  return {
    dsn,
    environment,
    release,
    sendDefaultPii: false,
    dataCollection: collectNothing,
    beforeSend: withoutPersonalData,
    beforeBreadcrumb: cleanBreadcrumb,
  };
}
