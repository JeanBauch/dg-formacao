// @vitest-environment node
import { context, trace, TraceFlags } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  test,
  vi,
} from "vitest";
import type { LogFields } from "./logger";

// Seam 3 (B4.2): the application's logger, read from what it prints to the
// console. Its configuration is the local one, stubbed before it loads.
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

// The records printed through each of the console's methods, each line read
// as JSON.
function spyOnConsole() {
  const spies = {
    error: vi.spyOn(console, "error").mockImplementation(() => {}),
    warn: vi.spyOn(console, "warn").mockImplementation(() => {}),
    log: vi.spyOn(console, "log").mockImplementation(() => {}),
  };
  const records = (method: keyof typeof spies) =>
    spies[method].mock.calls.map((args: unknown[]) => {
      expect(args).toHaveLength(1);
      return JSON.parse(String(args[0])) as Record<string, unknown>;
    });
  return { records };
}

async function loadLogger() {
  return import("./logger");
}

// An e-mail of a reserved domain, made at run time.
const someEmail = () => `pessoa.${Date.now()}@exemplo.test`;

describe("a record (B4.2)", () => {
  test("is one JSON line with its level, event, trace_id, release and env, and its fields", async () => {
    const { records } = spyOnConsole();
    const { logger, loggable } = await loadLogger();

    logger.error("email-send-failed", {
      email_kind: "verification",
      error: loggable(new TypeError(`no route to ${someEmail()}`)),
    });

    expect(records("error")).toEqual([
      {
        level: "error",
        event: "email-send-failed",
        trace_id: null,
        release: "unversioned",
        env: "local",
        email_kind: "verification",
        error: "TypeError",
      },
    ]);
  });

  test("goes through the console's method of its level", async () => {
    const { records } = spyOnConsole();
    const { logger } = await loadLogger();

    logger.warn("security-log-daily-cap-reached", { day: "2026-12-08" });
    logger.info("telemetry-export-off");
    logger.debug("some-detail");

    expect(records("warn")).toMatchObject([
      {
        level: "warn",
        event: "security-log-daily-cap-reached",
        day: "2026-12-08",
      },
    ]);
    expect(records("log")).toMatchObject([
      { level: "info", event: "telemetry-export-off" },
      { level: "debug", event: "some-detail" },
    ]);
    expect(records("error")).toEqual([]);
  });

  test("names the release of the commit when the environment has one", async () => {
    vi.stubEnv("APP_ENV", "ci");
    vi.stubEnv(
      "VERCEL_GIT_COMMIT_SHA",
      "0123456789abcdef0123456789abcdef01234567",
    );
    const { records } = spyOnConsole();
    const { logger } = await loadLogger();

    logger.info("telemetry-export-off");

    expect(records("log")).toMatchObject([
      {
        release: "0123456789abcdef0123456789abcdef01234567",
        env: "ci",
      },
    ]);
  });

  test("carries the trace_id of the active span", async () => {
    const manager = new AsyncLocalStorageContextManager().enable();
    context.setGlobalContextManager(manager);
    try {
      const { records } = spyOnConsole();
      const { logger } = await loadLogger();
      const span = trace.wrapSpanContext({
        traceId: "5b8efff798038103d269b633813fc60c",
        spanId: "eee19b7ec3c1b174",
        traceFlags: TraceFlags.SAMPLED,
      });

      context.with(trace.setSpan(context.active(), span), () =>
        logger.info("inside-a-request"),
      );

      expect(records("log")).toMatchObject([
        { trace_id: "5b8efff798038103d269b633813fc60c" },
      ]);
    } finally {
      context.disable();
    }
  });
});

describe("the closed list of keys (B4.2, NF-B4)", () => {
  test("has at most 50 keys, and every record's keys are in it", async () => {
    const { records } = spyOnConsole();
    const { logger, logKeys, loggable } = await loadLogger();

    logger.error("email-send-failed", {
      email_kind: "invite",
      error: loggable(new Error("boom")),
    });
    logger.warn("sign-in-lock-warnings-daily-budget-reached", {
      day: "2026-12-08",
    });

    expect(logKeys.length).toBeLessThanOrEqual(50);
    for (const record of [...records("error"), ...records("warn")]) {
      expect(logKeys).toEqual(expect.arrayContaining(Object.keys(record)));
    }
  });

  // The list is the one source of the keys: one that joins it reaches the
  // record, without a second list to keep in step.
  test("every key of the list a record may add reaches the record", async () => {
    const { records } = spyOnConsole();
    const { logger, logKeys } = await loadLogger();
    const everyRecordsKeys = ["level", "event", "trace_id", "release", "env"];
    const addedKeys = logKeys.filter((key) => !everyRecordsKeys.includes(key));
    const fields = Object.fromEntries(
      addedKeys.map((key) => [key, `value-of-${key}`]),
    ) as LogFields;

    logger.info("every-field", fields);

    expect(addedKeys).toEqual(["error", "email_kind", "day"]);
    expect(records("log")).toEqual([
      expect.objectContaining(
        Object.fromEntries(addedKeys.map((key) => [key, `value-of-${key}`])),
      ),
    ]);
    expectTypeOf<keyof LogFields>().toEqualTypeOf<
      "error" | "email_kind" | "day"
    >();
  });

  test("a key off the list is refused by the type and dropped at run time", async () => {
    const { records } = spyOnConsole();
    const { logger } = await loadLogger();
    const email = someEmail();

    // @ts-expect-error: "email" is not a key of the closed list.
    logger.warn("sign-up-attempt", { email, day: "2026-12-08" });

    expect(records("warn")).toEqual([
      {
        level: "warn",
        event: "sign-up-attempt",
        trace_id: null,
        release: "unversioned",
        env: "local",
        day: "2026-12-08",
      },
    ]);
  });

  test("a field can never override the level, the event, the trace_id, the release or the env", async () => {
    const { records } = spyOnConsole();
    const { logger } = await loadLogger();

    // @ts-expect-error: the fields of every record are not a caller's.
    logger.error("email-send-failed", { level: "info", env: "production" });

    expect(records("error")).toMatchObject([
      { level: "error", event: "email-send-failed", env: "local" },
    ]);
  });

  test("the error key takes only what loggable() made of a failure", async () => {
    const { records } = spyOnConsole();
    const { logger, loggable } = await loadLogger();
    const email = someEmail();

    // Never called: the type alone refuses a plain text.
    const withPlainText = () =>
      // @ts-expect-error: a plain text is no loggable error.
      logger.error("staff-invite-write-failed", { error: email });
    logger.error("staff-invite-write-failed", {
      error: loggable(new RangeError(email)),
    });

    expect(withPlainText).toBeTypeOf("function");
    expect(records("error").map((record) => record.error)).toEqual([
      "RangeError",
    ]);
  });
});
