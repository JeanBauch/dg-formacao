import { startTelemetryExport } from "@/infra/telemetry/export";
import { startErrorReporting } from "@/infra/telemetry/sentry";

// The server's instrumentation on Node (see ./instrumentation). The export
// starts first: the error reporting takes each event's trace from its spans.
startTelemetryExport();
startErrorReporting();
