import type { APIRequestContext, APIResponse } from "@playwright/test";
import { expect } from "./test";

// The policy and the security headers every response carries (C5.1 to C5.3),
// as the specs that walk the responses expect them.

// The DSN of the E2E's build step, whose origin joins connect-src.
const buildDsn = "http://chaveficticia@localhost:3190/1";

// The policy, whole, as the spec lists it.
export const policy =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline'; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self'; " +
  "media-src 'self'; " +
  `connect-src 'self' ${new URL(buildDsn).origin}; ` +
  "worker-src 'self'; " +
  "frame-src 'none'; " +
  "object-src 'none'; " +
  "base-uri 'self'; " +
  "form-action 'self'; " +
  "frame-ancestors 'none'";

// The policy above names the DSN of the E2E's build step. A build made without
// it would fail every test below with a diff of the whole policy, which does
// not say why: this check, made once by each worker before its first test,
// says what to run. A home that does not answer 200 says nothing of the DSN, so
// it fails with its own status.
let buildChecked: Promise<void> | undefined;

export function checkTheBuildHasTheDsn(request: APIRequestContext) {
  buildChecked ??= (async () => {
    const home = await request.get("/");
    if (home.status() !== 200) {
      throw new Error(
        `The home ${home.url()} answered ${home.status()}, not 200: the server is not ready, or its database is out of reach.`,
      );
    }
    if (
      !(await home.text()).includes(`data-error-reporting-dsn="${buildDsn}"`)
    ) {
      throw new Error(
        `The build does not carry the DSN these tests expect in the policy: export the variables of the E2E's build step in CI (see CLAUDE.md: APP_ENV, SIGNUP_ENABLED, DATABASE_URL, MAILER_ADAPTER), with SENTRY_DSN=${buildDsn}, and run \`pnpm build\` again.`,
      );
    }
  })();
  return buildChecked;
}

export const securityHeaders = {
  "content-security-policy": policy,
  "strict-transport-security": "max-age=63072000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "cross-origin-opener-policy": "same-origin",
};

export function expectSecurityHeaders(response: APIResponse) {
  const received = response.headers();
  const asked = Object.fromEntries(
    Object.keys(securityHeaders).map((name) => [name, received[name]]),
  );
  expect(asked, `${response.url()} (${response.status()})`).toEqual(
    securityHeaders,
  );
}
