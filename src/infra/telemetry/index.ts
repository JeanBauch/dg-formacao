import { type LogFields, logger } from "./logger";

// The telemetry interface (ADR-009, item 1): how the application tells the team
// something happened. The Sentry adapter comes with spec B (B4); until then the
// log is the only adapter.

// What a warning may carry: a name, and the fields of the log's closed list
// (B4.2). Never an e-mail, a name, a phone number or a token (RNF-OBS-01).
export type Telemetry = {
  warn(name: string, context: LogFields): void;
};

const logTelemetry: Telemetry = {
  warn(name, context) {
    logger.warn(name, context);
  },
};

// The application's telemetry: the log's, until the Sentry adapter comes
// (B4). The database tests put the in-process adapter in its place.
export const telemetry: Telemetry = logTelemetry;
