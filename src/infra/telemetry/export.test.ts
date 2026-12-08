// @vitest-environment node
import { context, logs, SpanStatusCode, trace } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { startOtlpServer } from "@/test/otlp-server";
import { fakeAfter, serveRequest } from "@/test/request-scope";

// Seam 6 (B4.3): the export of logs and traces by OTLP/HTTP, pointed at a
// local OTLP server of the test's own. No provider is reached.

// A test's first import of OpenTelemetry and Next.js is slow under the load of
// the whole suite, so the bound is generous.
vi.setConfig({ testTimeout: 60_000 });

const commitSha = "0123456789abcdef0123456789abcdef01234567";

// The provider's token is fictitious and made at run time, never a literal.
const token = `xaat-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;

let server: Awaited<ReturnType<typeof startOtlpServer>>;
let printed: string[];

beforeEach(async () => {
  server = await startOtlpServer();
  vi.stubEnv("APP_ENV", "ci");
  vi.stubEnv("SIGNUP_ENABLED", "true");
  vi.stubEnv(
    "DATABASE_URL",
    "postgresql://fake_user:fake_pass@localhost:5432/fake_db",
  );
  vi.stubEnv("MAILER_ADAPTER", "file");
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", commitSha);
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", server.url);
  vi.stubEnv(
    "OTEL_EXPORTER_OTLP_LOGS_HEADERS",
    `Authorization=Bearer ${token},X-Axiom-Dataset=dg-logs`,
  );
  vi.stubEnv(
    "OTEL_EXPORTER_OTLP_TRACES_HEADERS",
    `Authorization=Bearer ${token},X-Axiom-Dataset=dg-traces`,
  );
  printed = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((line: unknown) => {
      printed.push(String(line));
    });
  }
});

afterEach(async () => {
  trace.disable();
  logs.disable();
  context.disable();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.doUnmock("next/server");
  vi.resetModules();
  await server.close();
});

// The export and the logger, loaded with the test's configuration. A test
// that ran out of time goes on in the background: if it was still loading,
// it stops here rather than register its providers after the cleanup, where
// they would take the next test's place.
async function load(signal: AbortSignal) {
  const { startTelemetryExport } = await import("./export");
  const { logger } = await import("./logger");
  signal.throwIfAborted();
  return { startTelemetryExport, logger };
}

type KeyValue = { key: string; value: Record<string, unknown> };

// An OTLP attribute list, as a plain object of its string values.
function valuesOf(attributes: KeyValue[] | undefined) {
  return Object.fromEntries(
    (attributes ?? []).map(({ key, value }) => [key, value.stringValue]),
  );
}

function requestTo(path: string) {
  const found = server.requests.filter((request) => request.path === path);
  expect(found).toHaveLength(1);
  return found[0];
}

type ResourceItems<Item> = {
  resource: { attributes: KeyValue[] };
  scope: Item[];
};

function logRecordsOf(body: unknown) {
  const { resourceLogs } = body as {
    resourceLogs: {
      resource: { attributes: KeyValue[] };
      scopeLogs: {
        logRecords: {
          body: { stringValue: string };
          attributes: KeyValue[];
          traceId?: string;
        }[];
      }[];
    }[];
  };
  return resourceLogs.map(
    ({ resource, scopeLogs }) =>
      ({
        resource,
        scope: scopeLogs.flatMap(({ logRecords }) => logRecords),
      }) satisfies ResourceItems<unknown>,
  );
}

function spansOf(body: unknown) {
  const { resourceSpans } = body as {
    resourceSpans: {
      resource: { attributes: KeyValue[] };
      scopeSpans: {
        spans: {
          name: string;
          traceId: string;
          attributes: KeyValue[];
          events: { name: string; attributes: KeyValue[] }[];
          status: Record<string, unknown>;
        }[];
      }[];
    }[];
  };
  return resourceSpans.map(
    ({ resource, scopeSpans }) =>
      ({
        resource,
        scope: scopeSpans.flatMap(({ spans }) => spans),
      }) satisfies ResourceItems<unknown>,
  );
}

describe("the export (B4.3)", () => {
  test("sends a log record and a span to the OTLP server, each to its own dataset, both with env and release", async ({
    signal,
  }) => {
    const { startTelemetryExport, logger } = await load(signal);
    const exporting = startTelemetryExport();

    let traceId = "";
    trace.getTracer("test").startActiveSpan("a request", (span) => {
      traceId = span.spanContext().traceId;
      logger.info("inside-a-request");
      span.end();
    });
    await exporting.shutdown();

    const logsRequest = requestTo("/v1/logs");
    expect(logsRequest.headers).toMatchObject({
      authorization: `Bearer ${token}`,
      "x-axiom-dataset": "dg-logs",
    });
    const [logsResource] = logRecordsOf(logsRequest.body);
    expect(valuesOf(logsResource.resource.attributes)).toMatchObject({
      env: "ci",
      release: commitSha,
    });
    expect(logsResource.scope).toHaveLength(1);
    expect(logsResource.scope[0]).toMatchObject({
      body: { stringValue: "inside-a-request" },
      traceId,
    });
    expect(valuesOf(logsResource.scope[0].attributes)).toEqual({
      level: "info",
      event: "inside-a-request",
      trace_id: traceId,
      release: commitSha,
      env: "ci",
    });

    const tracesRequest = requestTo("/v1/traces");
    expect(tracesRequest.headers).toMatchObject({
      authorization: `Bearer ${token}`,
      "x-axiom-dataset": "dg-traces",
    });
    const [tracesResource] = spansOf(tracesRequest.body);
    expect(valuesOf(tracesResource.resource.attributes)).toMatchObject({
      env: "ci",
      release: commitSha,
    });
    expect(tracesResource.scope).toMatchObject([
      { name: "a request", traceId },
    ]);
  });

  test("the provider's token reaches no log record, nor the console", async ({
    signal,
  }) => {
    const { startTelemetryExport, logger } = await load(signal);
    const exporting = startTelemetryExport();

    logger.error("some-failure");
    await exporting.shutdown();

    expect(JSON.stringify(requestTo("/v1/logs").body)).not.toContain(token);
    expect(printed.join("\n")).not.toContain(token);
  });

  // Next.js puts each request's URL, path and query, on its span, and the
  // links of a password reset and of an e-mail verification carry a token.
  // Its server sets it when the span starts; its route handler, the path
  // Vercel takes, sets it again once the span has started.
  test("a span's request URL is left out of what is sent, whenever it was set", async ({
    signal,
  }) => {
    const { startTelemetryExport } = await load(signal);
    const exporting = startTelemetryExport();
    const linkToken = `${Math.random().toString(36).slice(2)}${Date.now()}`;
    const target = `/api/auth/reset-password/${linkToken}?callbackURL=%2Fredefinir-senha`;
    const tracer = trace.getTracer("test");

    tracer
      .startSpan("GET", {
        attributes: { "http.method": "GET", "http.target": target },
      })
      .end();
    const routeHandlers = tracer.startSpan("GET /api/auth/[...all]", {
      attributes: { "http.method": "GET" },
    });
    routeHandlers.setAttribute("http.target", target);
    routeHandlers.end();
    await exporting.shutdown();

    const [{ scope: spans }] = spansOf(requestTo("/v1/traces").body);
    expect(spans.map((span) => valuesOf(span.attributes))).toEqual([
      { "http.method": "GET", "http.target": "[redacted]" },
      { "http.method": "GET", "http.target": "[redacted]" },
    ]);
    expect(JSON.stringify(server.requests)).not.toContain(linkToken);
  });

  // Better Auth's and Next.js's spans record the failure they caught, and its
  // message as the span's status. A failed query's message holds the values
  // it sent: the e-mail, the name, the password hash.
  test("a span's failure is sent by its type alone, without its message or stack", async ({
    signal,
  }) => {
    const { startTelemetryExport } = await load(signal);
    const exporting = startTelemetryExport();
    const email = `pessoa.${Date.now()}@exemplo.test`;
    const failure = Object.assign(
      new Error(
        `Failed query: insert into "user" ("name", "email") values ($1, $2) params: Pessoa,${email}`,
      ),
      { name: "DrizzleQueryError" },
    );

    const span = trace.getTracer("test").startSpan("handler /sign-up/email");
    span.recordException(failure);
    span.setStatus({ code: SpanStatusCode.ERROR, message: failure.message });
    span.end();
    await exporting.shutdown();

    const [{ scope: spans }] = spansOf(requestTo("/v1/traces").body);
    expect(spans).toHaveLength(1);
    expect(spans[0].status).toEqual({ code: SpanStatusCode.ERROR });
    expect(
      spans[0].events.map((event) => ({
        name: event.name,
        attributes: valuesOf(event.attributes),
      })),
    ).toEqual([
      {
        name: "exception",
        attributes: { "exception.type": "DrizzleQueryError" },
      },
    ]);
    expect(JSON.stringify(server.requests)).not.toContain(email);
  });
});

// D4: on Vercel the function can freeze once its response has gone, before
// the batches leave on their own timer.
describe("within a request", () => {
  test("the records written in an after() callback, as a failed e-mail send's, are sent before the function ends", async ({
    signal,
  }) => {
    vi.doMock("next/server", () => ({ after: fakeAfter }));
    const { startTelemetryExport, logger } = await load(signal);
    const exporting = startTelemetryExport();

    await serveRequest(() =>
      trace
        .getTracer("test")
        .startActiveSpan("POST /api/auth/[...all]", (span) => {
          fakeAfter(async () => {
            logger.error("email-send-failed", { email_kind: "verification" });
            // The next send fails while the first record is on its way.
            await new Promise((resolve) => setImmediate(resolve));
            logger.error("email-send-failed", { email_kind: "invite" });
          });
          span.end();
        }),
    );

    const sent = server.requests
      .filter((request) => request.path === "/v1/logs")
      .flatMap((request) => logRecordsOf(request.body))
      .flatMap(({ scope }) => scope)
      .map((record) => valuesOf(record.attributes));
    expect(sent).toMatchObject([
      { event: "email-send-failed", email_kind: "verification" },
      { event: "email-send-failed", email_kind: "invite" },
    ]);
    expect(
      server.requests.filter((request) => request.path === "/v1/traces"),
    ).not.toEqual([]);
    await exporting.shutdown();
  });

  test("a failure of after() other than being outside a request is not swallowed", async ({
    signal,
  }) => {
    const failure = new Error(
      "`after()` will not work correctly, because `waitUntil` is not available in the current environment.",
    );
    vi.doMock("next/server", () => ({
      after: () => {
        throw failure;
      },
    }));
    const { startTelemetryExport, logger } = await load(signal);
    const exporting = startTelemetryExport();

    expect(() => trace.getTracer("test").startSpan("a request")).toThrow(
      failure,
    );
    expect(() => logger.error("some-failure")).toThrow(failure);
    await exporting.shutdown();
  });
});

describe("without the variables of the export", () => {
  test("nothing is exported, and the app logs telemetry-export-off", async ({
    signal,
  }) => {
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
    vi.stubEnv("OTEL_EXPORTER_OTLP_LOGS_HEADERS", "");
    vi.stubEnv("OTEL_EXPORTER_OTLP_TRACES_HEADERS", "");
    const { startTelemetryExport, logger } = await load(signal);

    const exporting = startTelemetryExport();
    trace.getTracer("test").startSpan("a request").end();
    logger.info("inside-a-request");
    await exporting.shutdown();

    expect(server.requests).toEqual([]);
    expect(printed.map((line) => JSON.parse(line) as unknown)).toContainEqual(
      expect.objectContaining({ level: "info", event: "telemetry-export-off" }),
    );
  });
});
