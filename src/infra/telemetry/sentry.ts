import "server-only";
import * as Sentry from "@sentry/nextjs";
import type { ErrorEvent, EventHint } from "@sentry/nextjs";
import type { Instrumentation } from "next";
import { after } from "next/server";
import { appRelease } from "@/domain/config/env";
import { env } from "@/env";
import { errorReportingOptions, withoutConsole } from "./error-reporting";
import { isOutsideARequest } from "./export";
import { type LogFields, loggable, logger } from "./logger";

// The server's error reporting (B4.4, ADR-009 item 1): the unexpected errors
// of the server go to Sentry, with the release and the environment, and
// nothing personal. Node only: the server's instrumentation starts it, after
// the export of logs and traces, whose trace each event names.

// What an event of the server may say (D5 and D6 of #71):
// - a failure, what `loggable()` makes of it, its name and the database's
//   code, and its stack. Never its message nor its causes', which for a failed
//   query hold the values it sent (RNF-OBS-01). A text thrown in place of an
//   Error is no exception, so it says no more than one; the app's own events,
//   which the SDK sends as a text too, name themselves in their `event` tag;
// - a request's error, its route's pattern in place of its path: the link of a
//   password reset carries its token in the path.
function asTheServerSendsIt(event: ErrorEvent, hint: EventHint): ErrorEvent {
  const thrown = event.exception?.values?.at(-1);
  const nextjs = event.contexts?.nextjs as Record<string, unknown> | undefined;
  const route =
    typeof nextjs?.router_path === "string" ? nextjs.router_path : undefined;
  return {
    ...event,
    ...(thrown && {
      exception: {
        values: [
          {
            ...thrown,
            value:
              thrown.value === event.tags?.event
                ? thrown.value
                : loggable(hint.originalException),
          },
        ],
      },
    }),
    ...(route !== undefined && {
      request: { method: event.request?.method, url: route },
      contexts: {
        ...event.contexts,
        nextjs: { ...nextjs, request_path: route },
      },
    }),
  };
}

type Reporting = {
  // Sends what is waiting, and stops the reporting.
  shutdown(): Promise<void>;
};

// Starts the reporting, once, when the server starts. Without its DSN, which
// is optional for now, nothing is sent, and the log says so. A test hands its
// own transport in place of the provider's.
export function startErrorReporting(
  transport?: Sentry.NodeOptions["transport"],
): Reporting {
  const dsn = env.SENTRY_DSN;
  if (!dsn) {
    logger.info("error-reporting-off");
    return { shutdown: () => Promise.resolve() };
  }
  const options = errorReportingOptions({
    dsn,
    environment: env.APP_ENV,
    release: appRelease(env),
  });
  Sentry.init({
    ...options,
    ...(transport && { transport }),
    // The export of logs and traces owns OpenTelemetry: the SDK registers no
    // provider of its own, samples no trace, and takes the trace of each
    // event from the export's active span.
    enableOpenTelemetrySetup: false,
    // No dedupe: a long-lived server sends the same event again from the same
    // line, as the cap's warning of another day, and each one counts. A
    // promise rejected and never handled is sent, and the reporting prints
    // nothing of it: its stack holds its message. What the framework's own
    // listener prints of it is outside the reporting.
    integrations: (defaults) => [
      ...withoutConsole(defaults).filter(
        ({ name }) => !["Dedupe", "OnUnhandledRejection"].includes(name),
      ),
      Sentry.onUnhandledRejectionIntegration({ mode: "none" }),
      Sentry.openTelemetryIntegration(),
    ],
    beforeSend: (event, hint) =>
      options.beforeSend(asTheServerSendsIt(event, hint)),
  });
  return { shutdown: () => Sentry.close().then(() => undefined) };
}

// On Vercel the function can freeze once its response has gone, before an
// event has left. So an event of a request holds a flush in after(), which
// keeps the function alive until the flush ends, as the export does. Outside
// a request, as at the start, there is no response to wait for, and the
// server keeps running while the event leaves.
let flushFailureReported = false;
function holdFlush() {
  if (!Sentry.isEnabled()) return;
  try {
    after(() => Sentry.flush(2000));
  } catch (error) {
    if (isOutsideARequest(error) || flushFailureReported) return;
    // The event still leaves, unless the function freezes first. The log,
    // not the reporting, says so, once, as the export does: a failure here
    // must not fail the request.
    flushFailureReported = true;
    logger.warn("error-reporting-flush-not-held", { error: loggable(error) });
  }
}

// An unexpected error the application caught: with its failure, or as a
// message when there is none. A no-op until the reporting has started.
export function reportUnexpectedError(event: string, error?: unknown) {
  if (error === undefined) {
    Sentry.captureMessage(event, { level: "error", tags: { event } });
  } else {
    Sentry.captureException(error, { tags: { event } });
  }
  holdFlush();
}

// A warning to the team, with the fields of its log record as tags.
export function reportWarning(event: string, context: LogFields) {
  Sentry.captureMessage(event, {
    level: "warning",
    tags: { ...context, event },
  });
  holdFlush();
}

// The instrumentation's `onRequestError`: an error a page, an action or a
// route of the server threw.
export const reportRequestError: Instrumentation.onRequestError = (
  error,
  request,
  context,
) => {
  Sentry.captureRequestError(error, request, context);
};
