// @vitest-environment node
import { context, logs, trace } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { startOtlpServer } from "@/test/otlp-server";

// Seam 6 (B4.3): the export of logs and traces by OTLP/HTTP, pointed at a
// local OTLP server of the test's own. No provider is reached.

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
  vi.resetModules();
  await server.close();
});

async function load() {
  const { startTelemetryExport } = await import("./export");
  const { logger } = await import("./logger");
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
        spans: { name: string; traceId: string; attributes: KeyValue[] }[];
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
  test("sends a log record and a span to the OTLP server, each to its own dataset, both with env and release", async () => {
    const { startTelemetryExport, logger } = await load();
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

  test("the provider's token reaches no log record, nor the console", async () => {
    const { startTelemetryExport, logger } = await load();
    const exporting = startTelemetryExport();

    logger.error("some-failure");
    await exporting.shutdown();

    expect(JSON.stringify(requestTo("/v1/logs").body)).not.toContain(token);
    expect(printed.join("\n")).not.toContain(token);
  });

  // Next.js names each request's span by its URL, path and query, and the
  // links of a password reset and of an e-mail verification carry a token.
  test("a span's request URL is left out of what is sent", async () => {
    const { startTelemetryExport } = await load();
    const exporting = startTelemetryExport();
    const linkToken = `${Math.random().toString(36).slice(2)}${Date.now()}`;

    trace
      .getTracer("test")
      .startSpan("GET", {
        attributes: {
          "http.method": "GET",
          "http.target": `/api/auth/reset-password/${linkToken}?callbackURL=%2Fredefinir-senha`,
        },
      })
      .end();
    await exporting.shutdown();

    const sent = JSON.stringify(requestTo("/v1/traces").body);
    expect(sent).toContain("http.method");
    expect(sent).not.toContain(linkToken);
  });
});

describe("without the variables of the export", () => {
  test("nothing is exported, and the app logs telemetry-export-off", async () => {
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
    vi.stubEnv("OTEL_EXPORTER_OTLP_LOGS_HEADERS", "");
    vi.stubEnv("OTEL_EXPORTER_OTLP_TRACES_HEADERS", "");
    const { startTelemetryExport, logger } = await load();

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
