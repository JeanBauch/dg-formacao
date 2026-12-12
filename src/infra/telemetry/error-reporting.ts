import type {
  Breadcrumb,
  ErrorEvent,
  Exception,
  StackFrame,
} from "@sentry/nextjs";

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

// An address of any alphabet, with its @ as it is or as a URL encodes it, once
// or twice. Each part is no longer than an address's may be, so a long text
// without an @ is read once, not once from each of its characters.
const email =
  /[\p{L}\p{N}._%+-]{1,64}(?:@|%(?:25)?40)[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63})*\.\p{L}{2,63}/giu;
// A URL quoted in a text, as a browser's error quotes the page's address: up
// to the space or the quote that ends it. Its scheme is short, for the same
// reason as an address's parts.
const url = /\b[a-z][a-z\d+.-]{0,31}:\/\/[^\s'"`<>]+/gi;
// A word of a text, up to a space, a quote or a bracket: a path the text quoted
// is one, from its first slash.
const word = /[^\s'"`<>()[\]{}]+/g;
// The token of a password reset's link, in a URL or in a path alone.
const resetToken = /\/reset-password\/[^/\s'"`<>?#]+/g;
// Four numbers joined by dots, which a sentence's period may end.
const ipv4 = /(?<!\d|\d\.)(?:\d{1,3}\.){3}\d{1,3}(?!\d|\.\d)/g;
// Hexadecimal groups joined by two colons or more, with a digit among them: an
// IPv6 address, and a time such as 12:30:45 too, which is masked with it.
const ipv6 =
  /(?<![\w:])(?=[\da-f:]*\d)(?:[\da-f]{0,4}:){2,7}[\da-f]{0,4}(?![\w:])/gi;

// A URL without its query and fragment, and without the token of a password
// reset's link, which goes in its path.
function withoutTokens(address: string) {
  return address
    .replace(/[?#][\s\S]*$/, "")
    .replace(resetToken, "/reset-password/[token]");
}

// A text without the e-mails and the IP addresses it held, and with the URLs
// and the paths it quoted as an event's URLs are sent.
function masked(text: string) {
  return text
    .replace(url, withoutTokens)
    .replace(word, (found) =>
      found.startsWith("/") ? withoutTokens(found) : found,
    )
    .replace(resetToken, "/reset-password/[token]")
    .replace(email, "[email]")
    .replace(ipv4, "[ip]")
    .replace(ipv6, "[ip]");
}

// A frame of a stack: a script inline in the page names the page's address
// as its file.
function cleanFrame(frame: StackFrame): StackFrame {
  return {
    ...frame,
    ...(frame.filename !== undefined && {
      filename: withoutTokens(frame.filename),
    }),
    ...(frame.abs_path !== undefined && {
      abs_path: withoutTokens(frame.abs_path),
    }),
  };
}

function cleanException(value: Exception): Exception {
  const frames = value.stacktrace?.frames;
  return {
    ...value,
    ...(value.value !== undefined && { value: masked(value.value) }),
    ...(frames && {
      stacktrace: { ...value.stacktrace, frames: frames.map(cleanFrame) },
    }),
  };
}

// A URL by its scheme and host alone. One that is not absolute loses its query
// and its token.
function originOf(address: string) {
  try {
    const { protocol, host } = new URL(address);
    return `${protocol}//${host}`;
  } catch {
    return withoutTokens(address);
  }
}

// The server's SDK keeps a breadcrumb of each request the server sends, in the
// category `http`, with its whole URL. The heartbeat's URL is a secret, with
// its token in the path (B4.12), so such a URL keeps its origin alone.
function cleanBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const data = breadcrumb.data && { ...breadcrumb.data };
  for (const key of ["url", "from", "to"]) {
    if (typeof data?.[key] === "string") data[key] = withoutTokens(data[key]);
  }
  if (breadcrumb.category === "http" && typeof data?.url === "string") {
    data.url = originOf(data.url);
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
// e-mail and no IP address in its texts; and no token in its URLs. Nor its
// extra data, which the app sets none of: the SDK copies there an object
// thrown in place of an Error, whole.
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
    extra: undefined,
    ...(request && { request }),
    ...(event.message !== undefined && { message: masked(event.message) }),
    ...(event.transaction !== undefined && {
      transaction: withoutTokens(event.transaction),
    }),
    ...(event.exception?.values && {
      exception: {
        ...event.exception,
        values: event.exception.values.map(cleanException),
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
