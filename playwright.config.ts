import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import {
  baseUrl,
  closedSignUpEnvironment,
  closedSignUpPort,
  closedSignUpUrl,
  databaseDownEnvironment,
  databaseDownPort,
  databaseDownUrl,
  e2eEnvironment,
  port,
} from "./e2e/support/environment";
import { threeEnginesTag } from "./e2e/support/engines";

// Better Auth refuses its default secret in production: each run makes its
// own, so no secret is ever written down.
function newSecret() {
  return randomBytes(32).toString("base64");
}

// The tests that run after every other: those that set the seed's holder's
// password or lock its account, and those that end a session of a seed staff
// account with a new sign-in.
const testsThatRunLast = ["password-reset.spec.ts", "staff-reauth.spec.ts"];

// The first server's secret, which the server with the database out of reach
// shares: a session cookie the first signed is one the other reads.
const secret = newSecret();

// The tests of the other two engines: those with the three engines' tag.
const threeEnginesGrep = new RegExp(threeEnginesTag);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: baseUrl,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "database", testMatch: "database.setup.ts" },
    // The suite signs in once per role and reuses the state (seam 5).
    {
      name: "holder",
      testMatch: "holder.setup.ts",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["database"],
    },
    {
      name: "admin",
      testMatch: "admin.setup.ts",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["database"],
    },
    {
      name: "chromium",
      testIgnore: testsThatRunLast,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["holder", "admin"],
    },
    // The other two engines run only the tests marked for the three of them
    // (C1.7, the tag in e2e/support/engines.ts), and the same tests of the
    // same files as Chromium run. Chromium covers Chrome and Edge, Firefox
    // covers Firefox and WebKit covers Safari.
    {
      name: "firefox",
      grep: threeEnginesGrep,
      testIgnore: testsThatRunLast,
      use: { ...devices["Desktop Firefox"] },
      dependencies: ["holder", "admin"],
    },
    {
      name: "webkit",
      grep: threeEnginesGrep,
      testIgnore: testsThatRunLast,
      use: { ...devices["Desktop Safari"] },
      dependencies: ["holder", "admin"],
    },
    // A password reset revokes every session of the account, the saved one
    // among them, and a lock stops its sign-in. So the tests that reset the
    // seed's holder's password or lock the account run only once all the
    // others have finished, the three engines included, and each file runs one
    // test at a time. So do the tests that make a seed staff session old and
    // sign in again, which ends it, apart from the others that sign the same
    // account in. A failure among the others leaves these out of that run,
    // which fails already.
    {
      name: "password-reset",
      testMatch: testsThatRunLast,
      fullyParallel: false,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["chromium", "firefox", "webkit"],
    },
  ],
  // Next's production server, locally and in CI, never the dev server: it
  // serves the build `pnpm build` made. The server refuses to start without a
  // valid configuration. A second server of the same build runs with the
  // public sign-up closed, which proves the sign-up page reads the switch as
  // the running server has it, not as the build had it (A2.20). A third one
  // has its database out of reach, for the error pages and the health check's
  // 503.
  webServer: [
    productionServer(port, baseUrl, e2eEnvironment, secret),
    productionServer(
      closedSignUpPort,
      closedSignUpUrl,
      closedSignUpEnvironment,
      newSecret(),
    ),
    productionServer(
      databaseDownPort,
      databaseDownUrl,
      databaseDownEnvironment,
      secret,
    ),
  ],
});

function productionServer(
  serverPort: number,
  url: string,
  env: Record<string, string>,
  serverSecret: string,
) {
  return {
    command: `pnpm start --port ${serverPort}`,
    url,
    env: { ...env, BETTER_AUTH_SECRET: serverSecret },
    reuseExistingServer: false,
    timeout: 120_000,
  };
}
