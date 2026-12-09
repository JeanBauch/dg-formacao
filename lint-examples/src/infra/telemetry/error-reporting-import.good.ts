import * as Sentry from "@sentry/nextjs";
import type { ErrorEvent } from "@sentry/nextjs";

export function report(error: unknown, event: ErrorEvent) {
  Sentry.captureException(error, { tags: { event: event.event_id } });
}
