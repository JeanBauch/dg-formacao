// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// Seam 3 (B4.2): a line of Better Auth's own logger, as the app's logger
// writes it.
beforeEach(() => {
  vi.stubEnv("APP_ENV", "local");
  vi.stubEnv("SIGNUP_ENABLED", "true");
  vi.stubEnv(
    "DATABASE_URL",
    "postgresql://fake_user:fake_pass@localhost:5432/fake_db",
  );
  vi.stubEnv("MAILER_ADAPTER", "file");
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
  vi.stubEnv("OTEL_EXPORTER_OTLP_LOGS_HEADERS", "");
  vi.stubEnv("OTEL_EXPORTER_OTLP_TRACES_HEADERS", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

// An e-mail of a reserved domain, made at run time.
const someEmail = () => `pessoa.${Date.now()}@exemplo.test`;

test("a line of Better Auth's is the better-auth-log event at its level, without Better Auth's text", async () => {
  const printed = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { printAuthLog } = await import("./loggable");
  const email = someEmail();

  // Better Auth 1.7.29 interpolates values in its messages, as here.
  printAuthLog("warn", `User with email ${email} not found`);

  expect(printed.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
    {
      level: "warn",
      event: "better-auth-log",
      trace_id: null,
      release: "unversioned",
      env: "local",
    },
  ]);
});

test("an error Better Auth hands its logger becomes the record's error, by its name and code", async () => {
  const printed = vi.spyOn(console, "error").mockImplementation(() => {});
  const { printAuthLog } = await import("./loggable");
  const failedQuery = Object.assign(
    new Error(`insert into "user" values ('${someEmail()}')`),
    { name: "PostgresError", code: "42501" },
  );

  printAuthLog("error", "Failed to create user", failedQuery);

  expect(printed.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
    expect.objectContaining({
      level: "error",
      event: "better-auth-log",
      error: "PostgresError (42501)",
    }),
  ]);
  expect(String(printed.mock.calls[0][0])).not.toContain("@exemplo.test");
});

test("an error handed as the message is the record's error too", async () => {
  const printed = vi.spyOn(console, "error").mockImplementation(() => {});
  const { printAuthLog } = await import("./loggable");

  printAuthLog("error", new TypeError(`bad ${someEmail()}`));

  expect(printed.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
    expect.objectContaining({ event: "better-auth-log", error: "TypeError" }),
  ]);
});
