import type { BrowserContext } from "@playwright/test";
import { expect } from "./test";

// Better Auth's session cookie, without the prefix it takes only under https.
const sessionCookie = "better-auth.session_token";

// The token of the browser's session, by which a test finds its row in the
// E2E's database. The cookie is signed: the token, a dot, and the signature.
export async function sessionTokenOf(context: BrowserContext) {
  const cookie = (await context.cookies()).find(
    ({ name }) => name === sessionCookie,
  );
  expect(cookie, `the browser holds ${sessionCookie}`).toBeDefined();
  return decodeURIComponent(cookie?.value ?? "").split(".")[0];
}
