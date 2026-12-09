import { createTransport, type ErrorEvent } from "@sentry/nextjs";
import type { Telemetry } from "./index";
import type { LogFields } from "./logger";

// The in-process adapter for the tests: it keeps each warning and each
// unexpected error it receives.
export function createFakeTelemetry() {
  const warnings: { name: string; context: LogFields }[] = [];
  const errors: { event: string; error: unknown }[] = [];
  const telemetry: Telemetry = {
    warn(name, context) {
      warnings.push({ name, context });
    },
    error(event, error) {
      errors.push({ event, error });
    },
  };
  return { telemetry, warnings, errors };
}

// The events of an envelope, as the SDK serializes it: a header line, then
// each item as a header line and a payload line.
function eventsIn(body: string | Uint8Array) {
  const lines = (
    typeof body === "string" ? body : new TextDecoder().decode(body)
  ).split("\n");
  const events: ErrorEvent[] = [];
  for (let line = 1; line + 1 < lines.length; line += 2) {
    const { type } = JSON.parse(lines[line]) as { type?: string };
    if (type === "event")
      events.push(JSON.parse(lines[line + 1]) as ErrorEvent);
  }
  return events;
}

// Seam 6: a transport in place of the provider's, which keeps each event the
// SDK sends, as it would leave the process, and answers as a provider that
// took it, once `answer` resolves when the test gives one. No provider is
// reached.
export function createFakeSentryTransport(answer?: () => Promise<void>) {
  const events: ErrorEvent[] = [];
  const transport = (options: Parameters<typeof createTransport>[0]) =>
    createTransport(options, async (request) => {
      events.push(...eventsIn(request.body));
      await answer?.();
      return { statusCode: 200 };
    });
  return { transport, events };
}
