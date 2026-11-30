// Where the sign-in leads when the requested return is missing or refused: the
// user's page.
export const defaultReturnPath = "/conta";

// Characters the browser drops from an address or reads in its own way: the
// control characters (a tab or a line break vanishes, so "/\t/x" becomes
// "//x") and the backslash, which it reads as a slash.
const ambiguousCharacter = /[\u0000-\u001f\u007f-\u009f\\]/;

// A slash or a backslash written encoded, which a server or a router may
// decode into a separator.
const encodedSeparator = /%2f|%5c/i;

// An origin no request of the app ever has, to resolve the path against: a
// path that leaves it is not a path of the app.
const ownOrigin = "https://retorno.invalid";

// The sign-in page, with `retorno` and, before it, a mark of why it is asked,
// if any. A slash needs no encoding in a query, so it stays as it is, and the
// address reads as /entrar?retorno=/conta.
function signInPathWith(requested: string, mark: Record<string, string>) {
  const query = new URLSearchParams({ ...mark, retorno: requested });
  return `/entrar?${query.toString().replaceAll("%2F", "/")}`;
}

// The sign-in page, keeping in `retorno` the path a private page was asked by
// (A2.9).
export function signInPath(requested: string) {
  return signInPathWith(requested, {});
}

// The sign-in a staff session past its 12 hours goes to, from a page or from
// the interface of an action that answered `reauth` (A4.9, A4.10): the same
// sign-in, marked as a new one, which keeps the path to return to.
export function reauthSignInPath(requested: string) {
  return signInPathWith(requested, { reauth: "1" });
}

// The sign-in a private page leads to when the session of the browser's cookie
// is no longer valid, as one that expired or was revoked: marked, so the page
// says the session has expired.
export function expiredSessionSignInPath(requested: string) {
  return signInPathWith(requested, { expirada: "1" });
}

// The path the sign-in returns to, from the one the request asked for (A2.9a):
// only a path of the app, which starts with "/" and not with "//" nor "/\".
// Anything else leads to the user's page. Better Auth refuses the sign-in's
// callback on the same grounds, the encoded separators and any backslash
// among them, so every path kept here is one it accepts.
export function returnPath(requested: string | null | undefined) {
  if (
    !requested ||
    !requested.startsWith("/") ||
    requested.startsWith("//") ||
    ambiguousCharacter.test(requested)
  ) {
    return defaultReturnPath;
  }
  const [path] = requested.split(/[?#]/);
  if (encodedSeparator.test(path)) return defaultReturnPath;
  return new URL(requested, ownOrigin).origin === ownOrigin
    ? requested
    : defaultReturnPath;
}
