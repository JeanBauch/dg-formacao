import { beforeEach, vi } from "vitest";
import { testBaseUrl } from "../base-url";
import { checkConsole, watchConsole } from "../console";
import { fakeMailer } from "../mailer";
import { testDatabase } from "./test-database";

// B4.1: every database test fails when a line printed to the console from the
// start of its first `beforeEach` to the end of its last cleanup carries an
// e-mail, an IP address or a token: the suite's `beforeEach` and `afterEach`,
// the cleanups they return, the test's `onTestFinished` callbacks and its
// fixtures' teardown count. Lines printed when a file loads and in `beforeAll`
// and `afterAll` are not checked. No suite turns this off; a line that is no
// personal data and is found anyway becomes a named exception in the guard,
// with its reason. This file's `beforeEach` runs before the suite's own, and
// the check it registers runs after every other cleanup, even when one of them
// throws.
beforeEach(({ task, onTestFinished }) => {
  watchConsole();
  onTestFinished(() => checkConsole(task.fullName));
});

// Seam 1: the database tests send e-mail through the in-process adapter, in
// place of the application's mailer, and each test starts with a mailer that
// has sent nothing.
vi.mock("@/infra/mailer", () => import("@/test/mailer"));

beforeEach(() => fakeMailer.reset());

// Runs before each database test file imports anything: the configuration the
// code under test validates when it loads, with the fictitious local values.
// It connects to the test database as the application role, so the database's
// refusals are real. Better Auth reads its base URL from its own variable, and
// the tests' one is https, as in every hosted environment (A2.7).
Object.assign(process.env, {
  APP_ENV: "ci",
  SIGNUP_ENABLED: "true",
  DATABASE_URL: testDatabase.appUrl,
  MAILER_ADAPTER: "file",
  VERCEL: "",
  BETTER_AUTH_URL: testBaseUrl,
});

// The security log's daily cap and the daily budget of lock warnings keep their
// defaults, the local database is reached without the project's CA, and the
// tests run outside any Vercel deployment, whatever the developer's shell
// exports; a file that tests another cap or budget, or a deployment, sets its
// own after this runs. The keys are deleted, as assigning undefined would
// store the text "undefined".
delete process.env.SECURITY_EVENTS_DAILY_CAP;
delete process.env.SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET;
delete process.env.DATABASE_CA_CERT;
delete process.env.VERCEL_ENV;
delete process.env.VERCEL_URL;
delete process.env.VERCEL_BRANCH_URL;
// Nor do they have the jobs' secret, but in a file that calls the job's route.
delete process.env.CRON_SECRET;
// Nor do they ever ping a real heartbeat: the job's tests point its adapter at
// a local server.
delete process.env.DAILY_JOB_HEARTBEAT_URL;
// Nor do they name a release, export logs and traces, or report errors, but in
// a file that starts the error reporting with its fake transport.
delete process.env.SENTRY_DSN;
delete process.env.VERCEL_GIT_COMMIT_SHA;
delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
delete process.env.OTEL_EXPORTER_OTLP_LOGS_HEADERS;
delete process.env.OTEL_EXPORTER_OTLP_TRACES_HEADERS;
