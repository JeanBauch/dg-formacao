import { afterEach, beforeEach, vi } from "vitest";
import { testBaseUrl } from "../base-url";
import { checkConsole, watchConsole } from "../console";
import { fakeMailer } from "../mailer";
import { testDatabase } from "./test-database";

// B4.1: every database test fails when a line it prints to the console, its
// hooks' included, carries an e-mail, an IP address or a token. No suite turns
// this off; a line that is no personal data and is found anyway becomes a
// named exception in the guard, with its reason. This file's `afterEach` runs
// after the suite's own, so their lines count too.
beforeEach(() => watchConsole());

afterEach(({ task }) => checkConsole(task.fullName));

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

// The security log's daily cap keeps its default, whatever the developer's shell
// exports; a file that tests another cap sets its own after this runs. The key
// is deleted, as assigning undefined would store the text "undefined".
delete process.env.SECURITY_EVENTS_DAILY_CAP;
