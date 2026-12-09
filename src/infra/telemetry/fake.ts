import { createTransport, type ErrorEvent } from "@sentry/nextjs";
import { eventsIn } from "@/test/sentry-envelope";
import type { Telemetry } from "./index";
import type { LogFields } from "./logger";

// The in-process adapter for the tests: it keeps each warning and each
// unexpected error it receives.
export function createFakeTelemetry() {
  const warnings: { event: string; context: LogFields }[] = [];
  const errors: { event: string; error: unknown }[] = [];
  const telemetry: Telemetry = {
    warn(event, context) {
      warnings.push({ event, context });
    },
    error(event, error) {
      errors.push({ event, error });
    },
  };
  return { telemetry, warnings, errors };
}

// Seam 6: a transport in place of the provider's, which keeps each event the
// SDK sends, as it would leave the process, and answers as a provider that
// took it, once `answer` resolves when the test gives one. No provider is
// reached.
export function createFakeSentryTransport(answer?: () => Promise<void>) {
  const events: ErrorEvent[] = [];
  const transport = (options: Parameters<typeof createTransport>[0]) =>
    createTransport(options, async (request) => {
      events.push(...eventsIn<ErrorEvent>(request.body));
      await answer?.();
      return { statusCode: 200 };
    });
  return { transport, events };
}
