import { type LogFields, loggable, logger } from "./logger";
import { reportUnexpected, reportWarning } from "./sentry";

// The telemetry interface (ADR-009, item 1): how the application tells the team
// something happened. Each event goes to the log and, once the error reporting
// has started, to Sentry.

// What a warning may carry: a name, and the fields of the log's closed list
// (B4.2). Never an e-mail, a name, a phone number or a token (RNF-OBS-01).
export type Telemetry = {
  warn(name: string, context: LogFields): void;
  // An unexpected error the application caught (B4.4): its event, and its
  // failure when there is one, which reaches the log by `loggable()` alone.
  error(event: string, error?: unknown): void;
};

// The application's telemetry. The database tests put the in-process adapter
// in its place.
export const telemetry: Telemetry = {
  warn(name, context) {
    logger.warn(name, context);
    reportWarning(name, context);
  },
  error(event, error) {
    logger.error(
      event,
      error === undefined ? undefined : { error: loggable(error) },
    );
    reportUnexpected(event, error);
  },
};
