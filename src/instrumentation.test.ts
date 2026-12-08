// @vitest-environment node
import { afterEach, expect, test, vi } from "vitest";

// A test's first import of the configuration, OpenTelemetry and Next.js is
// slow under the load of the whole suite, so the bound is generous.
vi.setConfig({ testTimeout: 60_000 });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

test("the server refuses to start when a required variable is missing", async () => {
  vi.stubEnv("APP_ENV", "local");
  vi.stubEnv("SIGNUP_ENABLED", "true");
  vi.stubEnv("MAILER_ADAPTER", "file");
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("VERCEL", "");
  const { register } = await import("./instrumentation");

  await expect(register()).rejects.toThrow(/DATABASE_URL/);
});

test("the server starts with a valid configuration", async () => {
  vi.stubEnv("APP_ENV", "local");
  vi.stubEnv("SIGNUP_ENABLED", "false");
  vi.stubEnv("MAILER_ADAPTER", "file");
  vi.stubEnv(
    "DATABASE_URL",
    "postgresql://dg_app:dg_app@localhost:5432/dg_formacao",
  );
  vi.stubEnv("VERCEL", "");
  const { register } = await import("./instrumentation");

  await expect(register()).resolves.toBeUndefined();
});

// B4.3: on Node, the start of a server starts the export of logs and traces,
// which without its variables exports nothing and says so in the log.
test("a server on Node starts the export of logs and traces", async () => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("APP_ENV", "local");
  vi.stubEnv("SIGNUP_ENABLED", "false");
  vi.stubEnv("MAILER_ADAPTER", "file");
  vi.stubEnv(
    "DATABASE_URL",
    "postgresql://dg_app:dg_app@localhost:5432/dg_formacao",
  );
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
  vi.stubEnv("OTEL_EXPORTER_OTLP_LOGS_HEADERS", "");
  vi.stubEnv("OTEL_EXPORTER_OTLP_TRACES_HEADERS", "");
  const printed = vi.spyOn(console, "log").mockImplementation(() => {});
  const { register } = await import("./instrumentation");

  await register();

  expect(
    printed.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown),
  ).toContainEqual(
    expect.objectContaining({ level: "info", event: "telemetry-export-off" }),
  );
});
