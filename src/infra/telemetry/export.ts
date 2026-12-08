import "server-only";
import { context, logs, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BatchLogRecordProcessor,
  LoggerProvider,
} from "@opentelemetry/sdk-logs";
import {
  BatchSpanProcessor,
  type SpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import { after } from "next/server";
import { appRelease } from "@/domain/config/env";
import { env } from "@/env";
import { logger } from "./logger";

// The export of logs and traces by OTLP/HTTP, in JSON (B4.3, ADR-009 item 7):
// the provider is its endpoint and headers, so another one is a change of
// variables. Each signal has its own headers, which name its own dataset, as
// the provider asks for one dataset per signal [F29]. Node only: the server's
// instrumentation starts it.

// A signal's headers as the variable writes them, name=value pairs separated
// by commas, each value URL-decoded as OpenTelemetry's own variables are. The
// configuration has checked the format.
function headersOf(variable: string) {
  return Object.fromEntries(
    variable.split(",").map((pair) => {
      const separator = pair.indexOf("=");
      return [
        pair.slice(0, separator).trim(),
        decodeURIComponent(pair.slice(separator + 1).trim()),
      ];
    }),
  );
}

// Next.js names the span of each request by its URL, path and query
// (`http.target`), and the links of a password reset and of an e-mail
// verification carry their token there. The URL is left out of every span
// before it is sent; the route's pattern (`http.route`) stays.
const requestUrlLeftOut: SpanProcessor = {
  onStart(span) {
    if (span.attributes["http.target"] !== undefined)
      span.setAttribute("http.target", "[redacted]");
  },
  onEnd() {},
  forceFlush: () => Promise.resolve(),
  shutdown: () => Promise.resolve(),
};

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

  // Every record and span names the environment and the release; the staging
  // and the production share the two datasets (B4.3).
  const resource = resourceFromAttributes({
    "service.name": "dg-formacao",
    env: env.APP_ENV,
    release: appRelease(env),
  });
  const base = endpoint.replace(/\/+$/, "");
  const loggerProvider = new LoggerProvider({
    resource,
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${base}/v1/logs`,
          headers: headersOf(logsHeaders),
        }),
      }),
    ],
  });

  const flush = () =>
    Promise.all([
      loggerProvider.forceFlush(),
      tracerProvider.forceFlush(),
    ]).then(() => undefined);

  // On Vercel the function can freeze once its response has gone, before the
  // batches leave on their own timer. So a request's first span holds a flush
  // in after(), which keeps the function alive until it ends. after() exists
  // only in the scope of a request: a span outside one, as at the start, is
  // left to the batch's timer, which a server that keeps running reaches.
  const flushing = new Set<string>();
  const flushAfterResponse: SpanProcessor = {
    onStart(span) {
      const { traceId } = span.spanContext();
      if (flushing.has(traceId)) return;
      try {
        after(() => flush().finally(() => flushing.delete(traceId)));
        flushing.add(traceId);
      } catch {
        // Outside a request: no response to wait for (see above).
      }
    },
    onEnd() {},
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };

  const tracerProvider = new TracerProvider({
    resource,
    spanProcessors: [
      requestUrlLeftOut,
      flushAfterResponse,
      new BatchSpanProcessor({
        exporter: new OTLPTraceExporter({
          url: `${base}/v1/traces`,
          headers: headersOf(tracesHeaders),
        }),
      }),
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
