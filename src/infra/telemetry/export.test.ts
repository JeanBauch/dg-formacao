// @vitest-environment node
import { context, logs, SpanStatusCode, trace } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { startHeartbeatServer } from "@/test/heartbeat-server";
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
  vi.unstubAllGlobals();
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

// The attributes of every log record the OTLP server got, in order.
function sentRecords() {
  return server.requests
    .filter((request) => request.path === "/v1/logs")
    .flatMap((request) => logRecordsOf(request.body))
    .flatMap(({ scope }) => scope)
    .map((record) => valuesOf(record.attributes));
}

// Resolves once the condition holds; the test's own timeout bounds the wait.
async function until(condition: () => boolean) {
  while (!condition()) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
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

  // Next.js wraps the global fetch, and makes of each request a span named
  // after its URL, which it keeps whole among the span's attributes. The
  // heartbeat's URL is a secret (B4.12): its path holds the token, with which
  // anyone could ping or silence the heartbeat.
  test("an outgoing request's URL, as a ping of the heartbeat through Next.js's fetch, is sent by its origin alone", async ({
    signal,
    onTestFinished,
  }) => {
    const { startTelemetryExport } = await load(signal);
    const { createPatchedFetcher } =
      await import("next/dist/server/lib/patch-fetch");
    const { workAsyncStorage } =
      await import("next/dist/server/app-render/work-async-storage.external");
    const { workUnitAsyncStorage } =
      await import("next/dist/server/app-render/work-unit-async-storage.external");
    const { httpHeartbeat } = await import("@/infra/heartbeat/http");
    vi.stubGlobal(
      "fetch",
      createPatchedFetcher(globalThis.fetch, {
        workAsyncStorage,
        workUnitAsyncStorage,
      }),
    );
    const heartbeat = await startHeartbeatServer();
    onTestFinished(() => heartbeat.close());
    const pingToken = `${Math.random().toString(36).slice(2)}${Date.now()}`;
    const exporting = startTelemetryExport();

    await httpHeartbeat({
      url: `${heartbeat.url}/api/v1/heartbeat/${pingToken}`,
    }).ping();
    await exporting.shutdown();

    expect(heartbeat.requests).toHaveLength(1);
    const [{ scope: spans }] = spansOf(requestTo("/v1/traces").body);
    expect(spans).toMatchObject([{ name: `fetch GET ${heartbeat.url}` }]);
    expect(valuesOf(spans[0].attributes)).toMatchObject({
      "http.url": heartbeat.url,
    });
    expect(JSON.stringify(server.requests)).not.toContain(pingToken);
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

  // Next.js starts a callback registered in the after phase inside the after()
  // call itself, so the flush it holds may run before after() returns.
  test("two records written in an after() callback, the second once the first was sent, are both sent before the function ends", async ({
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
            await until(() => sentRecords().length === 1);
            logger.error("email-send-failed", { email_kind: "invite" });
          });
          span.end();
        }),
    );

    expect(sentRecords()).toMatchObject([
      { event: "email-send-failed", email_kind: "verification" },
      { event: "email-send-failed", email_kind: "invite" },
    ]);
    await exporting.shutdown();
  });

  // A provider's flush asked for while another runs ends at once, without
  // sending, so the next flush must wait for both of the last one's.
  test("when the spans fail to send, the next request's records are still sent before its function ends", async ({
    signal,
  }) => {
    vi.doMock("next/server", () => ({ after: fakeAfter }));
    let releaseLogs = () => {};
    const logsReleased = new Promise<void>((resolve) => {
      releaseLogs = resolve;
    });
    server.answerWith(async (path) => {
      if (path === "/v1/traces") return 400;
      await logsReleased;
      return 200;
    });
    const { startTelemetryExport, logger } = await load(signal);
    const exporting = startTelemetryExport();
    const tracer = trace.getTracer("test");
    const serveFailedSend = (emailKind: string) =>
      serveRequest(() =>
        tracer.startActiveSpan("POST /api/auth/[...all]", (span) => {
          logger.error("email-send-failed", { email_kind: emailKind });
          span.end();
        }),
      );

    const first = serveFailedSend("verification");
    await until(() => server.requests.length === 2);
    const second = serveFailedSend("invite");
    const sentWhenSecondEnded = second.then(() =>
      sentRecords().map((record) => record.email_kind),
    );
    // Long enough for the spans' refusal to reach the export.
    await Promise.race([
      second,
      new Promise((resolve) => setTimeout(resolve, 500)),
    ]);
    releaseLogs();
    await first;

    expect(await sentWhenSecondEnded).toEqual(["verification", "invite"]);
    await exporting.shutdown();
  });

  // While the provider does not answer, requests keep coming: a request whose
  // records wait for one flush must not wait for every flush asked for before.
  test("while the provider does not answer, a request waits at most for the flush that runs and the one that sends its records", async ({
    signal,
  }) => {
    vi.doMock("next/server", () => ({ after: fakeAfter }));
    const unanswered: (() => void)[] = [];
    server.answerWith(
      () =>
        new Promise<number>((resolve) => unanswered.push(() => resolve(200))),
    );
    // Answers the oldest request the provider holds, once it has one.
    const answerOne = async () => {
      await until(() => unanswered.length > 0);
      unanswered.shift()?.();
    };
    const { startTelemetryExport, logger } = await load(signal);
    const exporting = startTelemetryExport();
    const ended = new Set<string>();
    const serveFailedSend = (emailKind: string) =>
      serveRequest(() => {
        logger.error("email-send-failed", { email_kind: emailKind });
      }).then(() => ended.add(emailKind));

    const served = [serveFailedSend("verification")];
    await until(() => unanswered.length === 1);
    // Two more requests come while the first one's flush waits.
    served.push(serveFailedSend("invite"), serveFailedSend("reset"));
    await new Promise((resolve) => setImmediate(resolve));
    await answerOne();
    // Their records leave together; one more request comes meanwhile.
    await until(() => unanswered.length === 1);
    served.push(serveFailedSend("lock-warning"));
    await new Promise((resolve) => setImmediate(resolve));
    await answerOne();
    await until(() => unanswered.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect([...ended].sort()).toEqual(["invite", "reset", "verification"]);
    expect(sentRecords().map((record) => record.email_kind)).toEqual([
      "verification",
      "invite",
      "reset",
      "lock-warning",
    ]);
    await answerOne();
    await Promise.all(served);
    await exporting.shutdown();
  });

  // In next dev with Cache Components, the validation render's after() never
  // runs its callbacks. The export keeps the requests whose flush it holds
  // up to the last 1,000.
  test("a request whose after() callback never runs is let go once 1,000 later requests hold their flush", async ({
    signal,
  }) => {
    const after = vi.fn();
    vi.doMock("next/server", () => ({ after }));
    const { startTelemetryExport, logger } = await load(signal);
    const exporting = startTelemetryExport();
    const tracer = trace.getTracer("test");

    const validationRender = tracer.startSpan("GET /");
    for (let request = 0; request < 1000; request += 1) {
      tracer.startSpan("GET /").end();
    }
    expect(after).toHaveBeenCalledTimes(1001);
    context.with(trace.setSpan(context.active(), validationRender), () => {
      logger.info("inside-the-validation-render");
    });

    expect(after).toHaveBeenCalledTimes(1002);
    validationRender.end();
    await exporting.shutdown();
  });

  // The span and the record are taken where the request is served: a failure
  // of the telemetry must not fail it.
  test("a failure of after() other than being outside a request fails neither the span nor the log, and the log says so once", async ({
    signal,
  }) => {
    vi.doMock("next/server", () => ({
      after: () => {
        throw new Error(
          "`after()` will not work correctly, because `waitUntil` is not available in the current environment.",
        );
      },
    }));
    const { startTelemetryExport, logger } = await load(signal);
    const exporting = startTelemetryExport();

    expect(() => {
      trace.getTracer("test").startSpan("a request").end();
      logger.error("some-failure");
      trace.getTracer("test").startSpan("another request").end();
    }).not.toThrow();
    await exporting.shutdown();

    expect(
      printed
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((record) => record.event === "telemetry-flush-not-held"),
    ).toEqual([
      {
        level: "warn",
        event: "telemetry-flush-not-held",
        trace_id: null,
        release: commitSha,
        env: "ci",
        error: "Error",
      },
    ]);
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
