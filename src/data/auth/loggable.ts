import "server-only";
import { type LogLevel, loggable, logger } from "@/infra/telemetry/logger";

// Writes a line of Better Auth's logger (its `logger.log`) as the
// better-auth-log event at its level. Better Auth's text is left out: its
// messages interpolate values, such as the e-mail of a sign-in, and it hands
// the error it caught to the logger whole, with the failed query and its
// token. Only an error, in the message or among the values, reaches the
// record, as `loggable` keeps it (RNF-OBS-01).
export function printAuthLog(
  level: LogLevel,
  message: unknown,
  ...values: unknown[]
) {
  const error = [message, ...values].find((value) => value instanceof Error);
  logger[level](
    "better-auth-log",
    error === undefined ? {} : { error: loggable(error) },
  );
}
