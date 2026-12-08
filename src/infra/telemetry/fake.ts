import type { Telemetry } from "./index";
import type { LogFields } from "./logger";

// The in-process adapter for the tests: it keeps each warning it receives.
export function createFakeTelemetry() {
  const warnings: { name: string; context: LogFields }[] = [];
  const telemetry: Telemetry = {
    warn(name, context) {
      warnings.push({ name, context });
    },
  };
  return { telemetry, warnings };
}
