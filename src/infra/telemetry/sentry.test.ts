// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { refusedWith, startHeartbeatServer } from "@/test/heartbeat-server";
import { nextTestIp } from "@/test/ip";
import { fakeAfter, serveRequest } from "@/test/request-scope";

// Seam 6 (B4.4): the server's error reporting, the real SDK with a fake
// transport in place of the provider's. No provider is reached.

// A test's first import of the SDK and Next.js is slow under the load of the
// whole suite, so the bound is generous.
vi.setConfig({ testTimeout: 60_000 });

const commitSha = "0123456789abcdef0123456789abcdef01234567";

// A fictitious DSN: its key is no real project's, and the fake transport takes
// the place of its address.
const dsn = "http://chaveficticia@localhost:9/1";

let printed: string[];
let shutdown: () => Promise<void>;

beforeEach(() => {
  vi.stubEnv("APP_ENV", "ci");
  vi.stubEnv("SIGNUP_ENABLED", "true");
  vi.stubEnv(
    "DATABASE_URL",
    "postgresql://fake_user:fake_pass@localhost:5432/fake_db",
  );
  vi.stubEnv("MAILER_ADAPTER", "file");
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", commitSha);
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
  vi.stubEnv("OTEL_EXPORTER_OTLP_LOGS_HEADERS", "");
  vi.stubEnv("OTEL_EXPORTER_OTLP_TRACES_HEADERS", "");
  vi.stubEnv("SENTRY_DSN", dsn);
  printed = [];
  shutdown = () => Promise.resolve();
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((line: unknown) => {
      printed.push(String(line));
    });
  }
});

afterEach(async () => {
  await shutdown();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.doUnmock("next/server");
  vi.resetModules();
});

// The error reporting and the telemetry, loaded with the test's configuration,
// the reporting started with the fake transport.
async function start(
  answer?: Parameters<typeof import("./fake").createFakeSentryTransport>[0],
) {
  const { startErrorReporting, reportRequestError } = await import("./sentry");
  const { telemetry } = await import("./index");
  const { createFakeSentryTransport } = await import("./fake");
  const fake = createFakeSentryTransport(answer);
  const reporting = startErrorReporting(fake.transport);
  shutdown = reporting.shutdown;
  return { telemetry, reportRequestError, events: fake.events, reporting };
}

// Values made at run time, so none is a literal a leak could match by chance.
const unique = () =>
  `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
const someEmail = () => `pessoa.${unique()}@exemplo.test`;

// A failed query as Drizzle throws it: its message holds the query and the
// values it sent, and its cause, the driver's error, the database's code. The
// event's stack quotes the test's own source lines, so what a leak would show
// is made at run time.
function failedQuery() {
  const email = someEmail();
  const name = `Pessoa ${unique()}`;
  const table = `tabela_${unique()}`;
  const failure = Object.assign(
    new Error(
      `Failed query: insert into "${table}" ("name", "email") values ($1, $2)\nparams: ${name},${email}`,
    ),
    {
      name: "DrizzleQueryError",
      cause: Object.assign(
        new Error(`permission denied for table ${table}, ${email}`),
        { code: "42501" },
      ),
    },
  );
  return { failure, sentValues: [email, name, table] };
}

describe("an unexpected error of the server (B4.4)", () => {
  test("reaches Sentry with the release of the commit and the environment, without the e-mail or the failed query", async () => {
    const { telemetry, events, reporting } = await start();
    const { failure, sentValues } = failedQuery();

    telemetry.error("auth-request-failed", failure);
    await reporting.shutdown();

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      release: commitSha,
      environment: "ci",
      level: "error",
      tags: { event: "auth-request-failed" },
    });
    // Its name and the database's code, as the log has them, and its stack.
    expect(events[0].exception?.values).toEqual([
      expect.objectContaining({
        type: "DrizzleQueryError",
        value: "DrizzleQueryError (42501)",
        stacktrace: expect.objectContaining({
          frames: expect.arrayContaining([expect.anything()]) as unknown,
        }) as unknown,
      }),
    ]);
    const sent = JSON.stringify(events);
    for (const value of sentValues) expect(sent).not.toContain(value);
  });

  // Next.js hands the instrumentation the request's path, query included, and
  // its headers. The link of a password reset carries its token in the path.
  test("of a request goes with the route's pattern, without the request's cookies, authorization, IP, path or query", async () => {
    const { reportRequestError, events, reporting } = await start();
    const linkToken = unique();
    const sessionToken = unique();
    const ip = nextTestIp();

    reportRequestError(
      new TypeError("falha inesperada"),
      {
        path: `/api/auth/reset-password/${linkToken}?callbackURL=%2Fredefinir-senha&token=${linkToken}`,
        method: "GET",
        headers: {
          cookie: `better-auth.session_token=${sessionToken}`,
          authorization: `Bearer ${sessionToken}`,
          "x-forwarded-for": ip,
          "user-agent": "Mozilla/5.0 (Navegador Fictício)",
        },
      },
      {
        routerKind: "App Router",
        routePath: "/api/auth/[...all]",
        routeType: "route",
        revalidateReason: undefined,
      },
    );
    await reporting.shutdown();

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      release: commitSha,
      environment: "ci",
      transaction: "GET /api/auth/[...all]",
      request: { method: "GET", url: "/api/auth/[...all]" },
    });
    expect(events[0].user).toBeUndefined();
    const sent = JSON.stringify(events);
    for (const value of [linkToken, sessionToken, ip]) {
      expect(sent).not.toContain(value);
    }
  });

  // What the SDK keeps of the request being served, as its HTTP integration
  // does on a server that serves it: the headers, the cookies, the query, the
  // body and the client's IP.
  test("caught while a request is served goes without the request's headers, cookies, query, body or IP", async () => {
    const { telemetry, events, reporting } = await start();
    const Sentry = await import("@sentry/nextjs");
    const sessionToken = unique();
    const email = someEmail();
    const ip = nextTestIp();
    const password = `senha-${unique()}`;

    Sentry.withIsolationScope((scope) => {
      scope.setSDKProcessingMetadata({
        normalizedRequest: {
          method: "POST",
          url: `https://dg-formacao.test/api/auth/sign-up/email?token=${sessionToken}`,
          query_string: `token=${sessionToken}`,
          headers: {
            cookie: `better-auth.session_token=${sessionToken}`,
            authorization: `Bearer ${sessionToken}`,
            "x-forwarded-for": ip,
          },
          cookies: { "better-auth.session_token": sessionToken },
          data: JSON.stringify({ email, password }),
        },
        ipAddress: ip,
      });
      telemetry.error("auth-request-server-error");
    });
    await reporting.shutdown();

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      level: "error",
      message: "auth-request-server-error",
    });
    expect(events[0].user).toBeUndefined();
    const sent = JSON.stringify(events);
    for (const value of [sessionToken, email, ip, password]) {
      expect(sent).not.toContain(value);
    }
  });
});

// The SDK keeps a breadcrumb of each request the server sends, with its whole
// URL, and sends it with the next event. The heartbeat's URL is a secret, with
// its token in the path (B4.12).
describe("a request the server sends, as a ping of the heartbeat", () => {
  test("goes in the next event's breadcrumbs by its origin alone", async ({
    onTestFinished,
  }) => {
    const { telemetry, events, reporting } = await start();
    const { httpHeartbeat } = await import("@/infra/heartbeat/http");
    const heartbeat = await startHeartbeatServer();
    onTestFinished(() => heartbeat.close());
    heartbeat.answerWith(refusedWith(503));
    const pingToken = unique();

    const failure = await httpHeartbeat({
      url: `${heartbeat.url}/api/v1/heartbeat/${pingToken}`,
    })
      .ping()
      .catch((error: unknown) => error);
    telemetry.error("daily-job-heartbeat-failed", failure);
    await reporting.shutdown();

    expect(events).toHaveLength(1);
    expect(events[0].breadcrumbs).toContainEqual(
      expect.objectContaining({
        category: "http",
        data: expect.objectContaining({ url: heartbeat.url }) as unknown,
      }),
    );
    expect(JSON.stringify(events)).not.toContain(pingToken);
  });
});

// A long-lived server sends the same event again, from the same line of the
// app: the cap is reached on another day, or the same failure comes back on
// the next request.
describe("the same event twice in a row", () => {
  test("a warning of each day reaches Sentry", async () => {
    const { telemetry, events, reporting } = await start();

    for (const day of ["2026-12-08", "2026-12-09"]) {
      telemetry.warn("security-log-daily-cap-reached", { day });
    }
    await reporting.shutdown();

    // The SDK may send them in either order.
    expect(events).toHaveLength(2);
    expect(events).toEqual(
      expect.arrayContaining(
        ["2026-12-08", "2026-12-09"].map((day) =>
          expect.objectContaining({
            level: "warning",
            tags: expect.objectContaining({ day }) as unknown,
          }),
        ),
      ),
    );
  });

  test("an unexpected error reaches Sentry each time", async () => {
    const { telemetry, events, reporting } = await start();

    for (let time = 0; time < 2; time++) {
      telemetry.error("auth-request-server-error");
    }
    await reporting.shutdown();

    expect(events).toHaveLength(2);
  });
});

// The stack of a failed query holds its message, with the values it sent: the
// reporting prints none of it. Only the listeners the reporting added run
// here; what the framework's own listener prints is outside the reporting.
describe("a promise rejected and never handled", () => {
  test("reaches Sentry, and the reporting prints nothing of it", async () => {
    const before = process.listeners("unhandledRejection");
    const { events, reporting } = await start();
    const { failure, sentValues } = failedQuery();
    const rejected = Promise.reject(failure);
    rejected.catch(() => {});

    // The listeners the reporting added, and no other.
    for (const listener of process.listeners("unhandledRejection")) {
      if (!before.includes(listener)) listener(failure, rejected);
    }
    await reporting.shutdown();

    expect(events).toHaveLength(1);
    const lines = printed.join("\n");
    for (const value of sentValues) expect(lines).not.toContain(value);
  });
});

describe("a text thrown in place of an Error", () => {
  test("reaches Sentry without the text", async () => {
    const { reportRequestError, events, reporting } = await start();
    const token = unique();

    reportRequestError(
      `falha com o link ${token}`,
      { path: "/conta", method: "GET", headers: {} },
      {
        routerKind: "App Router",
        routePath: "/(app)/conta",
        routeType: "render",
        revalidateReason: undefined,
      },
    );
    await reporting.shutdown();

    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain(token);
  });
});

describe("an object thrown in place of an Error", () => {
  test("reaches Sentry without its fields", async () => {
    const { reportRequestError, events, reporting } = await start();
    const email = someEmail();

    reportRequestError(
      { email },
      { path: "/conta", method: "POST", headers: {} },
      {
        routerKind: "App Router",
        routePath: "/(app)/conta",
        routeType: "action",
        revalidateReason: undefined,
      },
    );
    await reporting.shutdown();

    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain(email);
  });
});

// On Vercel the function can freeze once its response has gone, before the
// event has left.
describe("within a request", () => {
  test("an unexpected error is sent before the function ends", async () => {
    vi.doMock("next/server", () => ({ after: fakeAfter }));
    let answer = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const { telemetry, events } = await start(() => answered);
    let ended = false;

    const served = serveRequest(() => {
      telemetry.error("auth-request-server-error");
    }).then(() => {
      ended = true;
    });
    while (events.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    const endedBeforeTheAnswer = ended;
    answer();
    await served;

    expect(endedBeforeTheAnswer).toBe(false);
    expect(events).toMatchObject([{ message: "auth-request-server-error" }]);
  });
});

describe("when after() fails other than for being outside a request", () => {
  test("the request does not fail, and the log says so", async () => {
    vi.doMock("next/server", () => ({
      after: () => {
        throw new Error(
          "`after()` will not work correctly, because `waitUntil` is not available in the current environment.",
        );
      },
    }));
    const { telemetry, events, reporting } = await start();

    expect(() => telemetry.error("auth-request-server-error")).not.toThrow();
    await reporting.shutdown();

    expect(events).toHaveLength(1);
    expect(printed.map((line) => JSON.parse(line) as unknown)).toContainEqual(
      expect.objectContaining({
        level: "warn",
        event: "error-reporting-flush-not-held",
        error: "Error",
      }),
    );
  });

  test("the log says so once, not for each event", async () => {
    vi.doMock("next/server", () => ({
      after: () => {
        throw new Error("`after()` will not work correctly.");
      },
    }));
    const { telemetry, reporting } = await start();

    telemetry.error("auth-request-server-error");
    telemetry.warn("security-log-daily-cap-reached", { day: "2026-12-09" });
    await reporting.shutdown();

    expect(
      printed.filter((line) =>
        line.includes('"event":"error-reporting-flush-not-held"'),
      ),
    ).toHaveLength(1);
  });
});

describe("without the DSN", () => {
  test("nothing is sent, and the app logs error-reporting-off", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    const { telemetry, events, reporting } = await start();

    telemetry.error("auth-request-server-error");
    await reporting.shutdown();

    expect(events).toEqual([]);
    expect(printed.map((line) => JSON.parse(line) as unknown)).toContainEqual(
      expect.objectContaining({ level: "info", event: "error-reporting-off" }),
    );
  });
});
