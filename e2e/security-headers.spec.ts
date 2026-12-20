import type { APIRequestContext, APIResponse } from "@playwright/test";
import { seedAdmin } from "../src/test/seed-accounts";
import { routesOfTheBuild } from "./support/built-routes";
import { databaseDownUrl } from "./support/environment";
import { holderState } from "./support/holder-state";
import { signInAsSeedStaff } from "./support/staff";
import { expect, test } from "./support/test";

// Seam 5 (C5.1 to C5.3), on Chromium alone, against the production server: the
// headers of every response, as the browser's own requests get them. Each
// request is made with no redirect followed, so a redirect is judged by its
// own headers and not by those of the page it leads to.

// The policy, whole, as the spec lists it. The build of the E2E has the DSN
// http://chaveficticia@localhost:3190/1, whose origin joins connect-src.
const policy =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline'; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self'; " +
  "media-src 'self'; " +
  "connect-src 'self' http://localhost:3190; " +
  "worker-src 'self'; " +
  "frame-src 'none'; " +
  "object-src 'none'; " +
  "base-uri 'self'; " +
  "form-action 'self'; " +
  "frame-ancestors 'none'";

// The policy above names the DSN of the E2E's build step. A build made without
// it would fail every test below with a diff of the whole policy, which does
// not say why: this check, made once by each worker before its first test,
// says what to run.
const buildDsn = "http://chaveficticia@localhost:3190/1";
let buildChecked: Promise<void> | undefined;

function checkTheBuildHasTheDsn(request: APIRequestContext) {
  buildChecked ??= (async () => {
    const home = await (await request.get("/")).text();
    if (!home.includes(`data-error-reporting-dsn="${buildDsn}"`)) {
      throw new Error(
        `The build does not carry the DSN these tests expect in the policy: run \`SENTRY_DSN=${buildDsn} pnpm build\` again, as the E2E's build step in CI does.`,
      );
    }
  })();
  return buildChecked;
}

test.beforeEach(async ({ request }) => {
  await checkTheBuildHasTheDsn(request);
});

const securityHeaders = {
  "content-security-policy": policy,
  "strict-transport-security": "max-age=63072000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "cross-origin-opener-policy": "same-origin",
};

function expectSecurityHeaders(response: APIResponse) {
  const received = response.headers();
  const asked = Object.fromEntries(
    Object.keys(securityHeaders).map((name) => [name, received[name]]),
  );
  expect(asked, `${response.url()} (${response.status()})`).toEqual(
    securityHeaders,
  );
}

const built = routesOfTheBuild();

// A page the build generated that the spec does not know of enters by itself;
// a route with a parameter needs an example in e2e/support/built-routes.ts.
function addressOf({ route, address }: (typeof built)[number]) {
  expect(
    address,
    `${route} has a parameter: declare an address for it in routeExamples (e2e/support/built-routes.ts)`,
  ).toBeDefined();
  return address as string;
}

test.describe("every route of the build, without a session (C5.1, C5.2, C5.3)", () => {
  test("the build has routes to walk", () => {
    expect(built.length).toBeGreaterThan(0);
  });

  for (const route of built) {
    test(`${route.route} (${route.kind}) has the policy and the security headers`, async ({
      request,
    }) => {
      const response = await request.get(addressOf(route), {
        maxRedirects: 0,
      });

      expectSecurityHeaders(response);
    });
  }
});

test.describe("every route of the build, signed in as a holder (C5.3)", () => {
  test.use({ storageState: holderState });

  for (const route of built.filter(({ kind }) => kind === "page")) {
    test(`${route.route} has the policy and the security headers`, async ({
      request,
    }) => {
      const response = await request.get(addressOf(route), {
        maxRedirects: 0,
      });

      expectSecurityHeaders(response);
    });
  }
});

test("every page of the build, signed in as staff, has the policy and the security headers (C5.3)", async ({
  page,
}) => {
  await signInAsSeedStaff(page, "/backoffice", seedAdmin);

  for (const route of built.filter(({ kind }) => kind === "page")) {
    const response = await page.request.get(addressOf(route), {
      maxRedirects: 0,
    });

    expectSecurityHeaders(response);
  }
});

test("a file of the build's static assets has the policy and the security headers (C5.3)", async ({
  request,
}) => {
  const home = await (await request.get("/")).text();
  const file = home.match(/\/_next\/static\/[^"'\s)\\]+\.(?:js|css)/)?.[0];
  expect(file, "the home names no static file").toBeDefined();

  const response = await request.get(file as string, { maxRedirects: 0 });

  expect(response.status()).toBe(200);
  expectSecurityHeaders(response);
});

test("an address the app does not have answers 404 with the policy and the security headers (C5.3)", async ({
  request,
}) => {
  const response = await request.get("/pagina-que-nao-existe", {
    maxRedirects: 0,
  });

  expect(response.status()).toBe(404);
  expectSecurityHeaders(response);
});

// Next applies the configuration's headers before Proxy (F11): the redirect of
// a visitor with no session carries them itself, not only the sign-in page it
// leads to.
test.describe("a private page opened with no session (C5.3)", () => {
  for (const [path, returnsTo] of [
    ["/conta", "/conta"],
    ["/backoffice", "/backoffice"],
  ]) {
    test(`${path} redirects to the sign-in with the policy and the security headers`, async ({
      request,
    }) => {
      const response = await request.get(path, { maxRedirects: 0 });

      expect(response.status()).toBe(307);
      expect(response.headers().location).toContain(
        `/entrar?retorno=${returnsTo}`,
      );
      expectSecurityHeaders(response);
    });
  }
});

test("the health check of the server with no database, which answers 503, has the policy and the security headers (C5.3)", async ({
  request,
}) => {
  const response = await request.get(`${databaseDownUrl}/api/health`, {
    maxRedirects: 0,
  });

  expect(response.status()).toBe(503);
  expectSecurityHeaders(response);
});
