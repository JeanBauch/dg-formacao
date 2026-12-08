import "server-only";
import {
  type Attributes,
  isSpanContextValid,
  logs,
  SeverityNumber,
  trace,
} from "@opentelemetry/api";
import { appRelease } from "@/domain/config/env";
import { env } from "@/env";

// The application's log (B4.2): each record is one line of JSON on the console
// and, once the export has started (`startTelemetryExport`), a log record sent
// by OTLP. A record holds only the keys of a closed list, so no personal data
// reaches it (RNF-OBS-01, RNF-SEG-15) and the provider's dataset stays far
// from its 256 fields [F29].

// The keys of every record, which the logger fills itself.
const everyRecordsKeys = [
  "level",
  "event",
  "trace_id",
  "release",
  "env",
] as const;

// The keys a record may add, the one place a new key joins the list, up to 50
// keys in all (NF-B4). Its value is a text, unless `NarrowerValues` says
// otherwise.
const addedKeys = [
  // What `loggable()` made of the failure.
  "error",
  // The kind of e-mail a send was of, such as "verification".
  "email_kind",
  // A UTC day, as 2026-12-08.
  "day",
] as const;

export const logKeys = [...everyRecordsKeys, ...addedKeys] as const;

export type LogKey = (typeof logKeys)[number];

export type LogLevel = "debug" | "info" | "warn" | "error";

declare const loggableBrand: unique symbol;

// A failure as a log may say it: its name and the database's error code, the
// only text `loggable()` makes of it.
export type LoggableError = string & { readonly [loggableBrand]: true };

// The added keys whose value is narrower than a text.
type NarrowerValues = { error: LoggableError };

type AddedKey = (typeof addedKeys)[number];

// The fields a record may add to those of every record. A key off this type
// is refused by the compiler, and dropped at run time.
export type LogFields = {
  [Key in AddedKey]?: Key extends keyof NarrowerValues
    ? NarrowerValues[Key]
    : string;
};

// The database's error code of a failure: that of its innermost cause with
// one. A failed query wraps the driver's error, which has the code, and Better
// Auth can wrap the failed query in turn. The walk stops after a few causes,
// so a chain that loops back cannot hold the log.
function databaseCode(error: Error) {
  let code: string | undefined;
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === "object"; depth += 1) {
    const { code: own, cause } = (current ?? {}) as {
      code?: unknown;
      cause?: unknown;
    };
    if (typeof own === "string") code = own;
    current = cause;
  }
  return code;
}

// What a failure may say in a log: its name and the database's error code.
// Never its message, which for a failed query carries the values it sent: the
// name, the e-mail and the full IP among them (RNF-OBS-01, RNF-SEG-15).
export function loggable(error: unknown) {
  if (!(error instanceof Error)) return "unknown error" as LoggableError;
  const code = databaseCode(error);
  return (
    code === undefined ? error.name : `${error.name} (${code})`
  ) as LoggableError;
}

const isAddedKey = (key: string): key is AddedKey =>
  (addedKeys as readonly string[]).includes(key);

const severity: Record<LogLevel, SeverityNumber> = {
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

const release = appRelease(env);

// The trace of the request being served, or null outside one.
function activeTraceId() {
  const spanContext = trace.getActiveSpan()?.spanContext();
  return spanContext && isSpanContextValid(spanContext)
    ? spanContext.traceId
    : null;
}

function write(level: LogLevel, event: string, fields: LogFields = {}) {
  const record: Record<string, string | null> = {
    level,
    event,
    trace_id: activeTraceId(),
    release,
    env: env.APP_ENV,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (isAddedKey(key) && typeof value === "string") record[key] = value;
  }

  const line = JSON.stringify(record);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);

  // A no-op until the export has started. The record's trace and span come
  // from the active context, as the console's trace_id does; an attribute
  // holds no null, so a key without a value is left out.
  const attributes: Attributes = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== null) attributes[key] = value;
  }
  logs.getLogger("dg-formacao").emit({
    severityNumber: severity[level],
    severityText: level,
    body: event,
    attributes,
  });
}

// The application's logger: a record names its event, in kebab-case, and may
// add the fields of `LogFields`.
export const logger = {
  debug: (event: string, fields?: LogFields) => write("debug", event, fields),
  info: (event: string, fields?: LogFields) => write("info", event, fields),
  warn: (event: string, fields?: LogFields) => write("warn", event, fields),
  error: (event: string, fields?: LogFields) => write("error", event, fields),
};
