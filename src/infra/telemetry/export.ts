import "server-only";
import { context, logs, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BatchLogRecordProcessor,
  type LogRecordProcessor,
  LoggerProvider,
} from "@opentelemetry/sdk-logs";
import {
  BatchSpanProcessor,
  type ReadableSpan,
  type SpanExporter,
  type SpanProcessor,
  type TimedEvent,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import { after } from "next/server";
import { appRelease } from "@/domain/config/env";
import { env } from "@/env";
import { loggable, logger } from "./logger";

// The export of logs and traces by OTLP/HTTP, in JSON (B4.3, ADR-009 item 7):
// the provider is its endpoint and headers, so another one is a change of
// variables. Each signal has its own headers, which name its own dataset, as
// the provider asks for one dataset per signal [F29]. Node only: the server's
// instrumentation starts it.

// A failure a span recorded, by its type alone (see `sendable`).
function typeOnly(event: TimedEvent): TimedEvent {
  if (event.name !== "exception") return event;
  const type = event.attributes?.["exception.type"];
  return {
    ...event,
    attributes: type === undefined ? {} : { "exception.type": type },
  };
}

// An absolute URL in a span's name or in an attribute, up to the space or the
// quote that ends it. Its scheme is short, so a long text is read once.
const absoluteUrl = /\b[a-z][a-z\d+.-]{0,31}:\/\/[^\s'"`<>]+/gi;

// A text whose absolute URLs keep their scheme and host alone.
function originsOnly(text: string) {
  return text.replace(absoluteUrl, (found) => {
    const address = URL.parse(found);
    return address === null ? "[url]" : `${address.protocol}//${address.host}`;
  });
}

function attributesWithOriginsOnly(attributes: ReadableSpan["attributes"]) {
  return Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => [
      key,
      typeof value === "string" ? originsOnly(value) : value,
    ]),
  );
}

// What of a span may leave the server (RNF-OBS-01):
// - Next.js puts each request's URL, path and query (`http.target`), on its
//   span, when the span starts and, in its route handler, the path Vercel
//   takes, once it has started. The links of a password reset and of an
//   e-mail verification carry their token there, so the URL becomes a marker;
//   the route's pattern (`http.route`) stays.
// - Next.js wraps the global fetch, and names each request's span after its
//   URL, which it keeps whole among the span's attributes. The heartbeat's URL
//   is a secret, with its token in the path (B4.12), so an absolute URL, in
//   the name or in any attribute, keeps its origin alone.
// - Better Auth's and Next.js's spans record a failure they caught, with its
//   message and stack, and take its message as their status. A failed query's
//   message holds the values it sent, such as the e-mail, the name or the
//   password hash, so a failure keeps its type alone and the status its code.
// It is taken as the span is sent, when nothing can change it any more.
function sendable(span: ReadableSpan): ReadableSpan {
  const attributes = attributesWithOriginsOnly(span.attributes);
  return {
    name: originsOnly(span.name),
    kind: span.kind,
    spanContext: () => span.spanContext(),
    parentSpanContext: span.parentSpanContext,
    startTime: span.startTime,
    endTime: span.endTime,
    duration: span.duration,
    ended: span.ended,
    resource: span.resource,
    instrumentationScope: span.instrumentationScope,
    links: span.links,
    droppedAttributesCount: span.droppedAttributesCount,
    droppedEventsCount: span.droppedEventsCount,
    droppedLinksCount: span.droppedLinksCount,
    attributes:
      "http.target" in attributes
        ? { ...attributes, "http.target": "[redacted]" }
        : attributes,
    events: span.events.map(typeOnly),
    status: { code: span.status.code },
  };
}

// An exporter that sends what `sendable` keeps of each span.
function sendingWhatMayLeave(exporter: SpanExporter): SpanExporter {
  return {
    export: (spans, done) => exporter.export(spans.map(sendable), done),
    shutdown: () => exporter.shutdown(),
    forceFlush: () => exporter.forceFlush?.() ?? Promise.resolve(),
  };
}

// Whether after() refused for being called outside a request: Next.js 16.5
// throws an Error that says so, and offers no other way to know it. Its own
// source holds the wording as one that may change.
export function isOutsideARequest(error: unknown) {
  return (
    error instanceof Error && error.message.includes("outside a request scope")
  );
}

type Exporting = {
  // Sends what is waiting, and stops the export.
  shutdown(): Promise<void>;
};

// Starts the export, once, when the server starts. Without its variables,
// which are optional for now, nothing is exported, and the log says so.
export function startTelemetryExport(): Exporting {
  const {
    OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
    OTEL_EXPORTER_OTLP_LOGS_HEADERS: logsHeaders,
    OTEL_EXPORTER_OTLP_TRACES_HEADERS: tracesHeaders,
  } = env;
  if (!endpoint || !logsHeaders || !tracesHeaders) {
    logger.info("telemetry-export-off");
    return { shutdown: () => Promise.resolve() };
  }

  // On Vercel the function can freeze once its response has gone, before the
  // batches leave on their own timer. So a span or a record of a request holds
  // a flush in after(), which keeps the function alive until the flush ends:
  // the request's first one holds a flush that runs after the response, and
  // one written once that flush has begun, as in an after() callback, holds
  // another. The flushes run one after the other: a provider's flush asked
  // for while another runs ends at once, without sending what came since. So
  // one asked for while a flush runs is the next one, which starts once both
  // providers have finished the running one, and takes all that came since.
  // Every later ask before it starts joins it: while the provider does not
  // answer, a request waits for two flushes at most, not for each one asked
  // for before it.
  let running: Promise<void> | undefined;
  let next: Promise<void> | undefined;
  const start = () => {
    running = Promise.allSettled([
      loggerProvider.forceFlush(),
      tracerProvider.forceFlush(),
    ]).then(() => {
      running = undefined;
    });
    return running;
  };
  const flush = () => {
    if (running === undefined) return start();
    next ??= running.then(() => {
      next = undefined;
      return start();
    });
    return next;
  };
  // The requests, by their trace, whose flush is held and has not begun. A
  // callback may never run, as in next dev's validation render, so only the
  // last ones are kept: a request let go holds one more flush, no harm.
  const held = new Set<string>();
  const heldAtMost = 1000;
  let afterFailureReported = false;
  // The trace is marked before after() is called: in the after phase,
  // Next.js starts the callback, which unmarks it, inside the call itself.
  const holdFlush = (traceId: string | undefined) => {
    if (traceId !== undefined) {
      if (held.has(traceId)) return;
      if (held.size === heldAtMost) {
        held.delete(held.values().next().value as string);
      }
      held.add(traceId);
    }
    try {
      after(() => {
        if (traceId !== undefined) held.delete(traceId);
        return flush();
      });
    } catch (error) {
      if (traceId !== undefined) held.delete(traceId);
      // after() exists only in the scope of a request. Outside one, as at
      // the start, there is no response to wait for, and the batch's timer
      // sends what waits on a server that keeps running.
      if (isOutsideARequest(error) || afterFailureReported) return;
      // Any other failure leaves the batch's timer to send too, and the log
      // says so, once. A processor never throws: the span or the record is
      // taken where the request is served, and its failure would fail the
      // request. The record holds another flush, which this flag ends.
      afterFailureReported = true;
      logger.warn("telemetry-flush-not-held", { error: loggable(error) });
    }
  };

  // Every record and span names the environment and the release; the staging
  // and the production share the two datasets (B4.3).
  const resource = resourceFromAttributes({
    "service.name": "dg-formacao",
    env: env.APP_ENV,
    release: appRelease(env),
  });
  const base = endpoint.replace(/\/+$/, "");

  // Each holds its flush after the batch has taken the record or the span.
  const recordFlushHeld: LogRecordProcessor = {
    onEmit: (record) => holdFlush(record.spanContext?.traceId),
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };
  const spanFlushHeld: SpanProcessor = {
    onStart: (span) => holdFlush(span.spanContext().traceId),
    onEnd: (span) => holdFlush(span.spanContext().traceId),
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };

  const loggerProvider = new LoggerProvider({
    resource,
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${base}/v1/logs`,
          headers: logsHeaders,
        }),
      }),
      recordFlushHeld,
    ],
  });
  const tracerProvider = new TracerProvider({
    resource,
    spanProcessors: [
      new BatchSpanProcessor({
        exporter: sendingWhatMayLeave(
          new OTLPTraceExporter({
            url: `${base}/v1/traces`,
            headers: tracesHeaders,
          }),
        ),
      }),
      spanFlushHeld,
    ],
  });

  context.setGlobalContextManager(
    new AsyncLocalStorageContextManager().enable(),
  );
  trace.setGlobalTracerProvider(tracerProvider);
  logs.setGlobalLoggerProvider(loggerProvider);

  return {
    shutdown: () =>
      Promise.all([loggerProvider.shutdown(), tracerProvider.shutdown()]).then(
        () => undefined,
      ),
  };
}
