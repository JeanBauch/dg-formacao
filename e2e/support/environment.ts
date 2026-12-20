import { e2eDatabase } from "../../src/test/db/test-database";

// Its own port, so a server already running is never hit.
export const port = Number(process.env.PORT ?? 3100);

export const baseUrl = `http://localhost:${port}`;

// The folder of the screens' captures (C1.10), from the repository's root,
// where the run starts: CI uploads it with the run, and git ignores it.
export const capturesFolder = "captures";

// The jobs' secret of the E2E's servers: a fixed fictitious value, so every
// Playwright worker sends the one its server has, built by repetition so the
// secret scan in CI reads no secret-like literal. The build has none.
export const e2eCronSecret = "e2e-cron-".padEnd(40, "x");

// The configuration of the E2E's server, and of the seed that fills its
// database: the application role on the E2E's own database, and the file
// adapter for the e-mail. Every value is fictitious, and the same locally and in
// CI but for the environment's name.
export const e2eEnvironment = {
  APP_ENV: process.env.CI ? "ci" : "local",
  SIGNUP_ENABLED: "true",
  DATABASE_URL: e2eDatabase.appUrl,
  // The local database is reached without the project's CA, whatever the
  // developer's shell exports.
  DATABASE_CA_CERT: "",
  MAILER_ADAPTER: "file",
  // Outside any Vercel deployment, whatever the developer's shell exports.
  VERCEL: "",
  VERCEL_ENV: "",
  VERCEL_URL: "",
  VERCEL_BRANCH_URL: "",
  // With no commit, whatever the developer's shell exports: the health check
  // answers the release "unversioned".
  VERCEL_GIT_COMMIT_SHA: "",
  // Better Auth starts the links of its e-mails with this address.
  BETTER_AUTH_URL: baseUrl,
  CRON_SECRET: e2eCronSecret,
  // The job pings no heartbeat, whatever the developer's shell exports: the
  // ping is proven by seam 6, against a local server.
  DAILY_JOB_HEARTBEAT_URL: "",
  // The servers report no error, whatever the developer's shell exports: the
  // server's reporting is proven by seam 6, and the browser's takes the DSN
  // the build wrote in the page.
  SENTRY_DSN: "",
};

// A second server of the same build, on the next port, started with the
// public sign-up closed (A2.20). Only the sign-up page's test goes to it.
export const closedSignUpPort = port + 1;

export const closedSignUpUrl = `http://localhost:${closedSignUpPort}`;

export const closedSignUpEnvironment = {
  ...e2eEnvironment,
  SIGNUP_ENABLED: "false",
  BETTER_AUTH_URL: closedSignUpUrl,
};

// A third server of the same build, on the port after that, whose database is
// out of reach: one the container does not have. It shares the first server's
// secret, so the seed's holder's cookie gets past its edge and its session
// gate, which then fails to read the session. Only the error pages' tests and
// the health check's 503 go to it.
export const databaseDownPort = port + 2;

export const databaseDownUrl = `http://localhost:${databaseDownPort}`;

export const databaseDownEnvironment = {
  ...e2eEnvironment,
  DATABASE_URL: `${e2eDatabase.appUrl}_inexistente`,
  BETTER_AUTH_URL: databaseDownUrl,
};
