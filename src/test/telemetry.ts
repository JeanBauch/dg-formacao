import { createFakeTelemetry } from "@/infra/telemetry/fake";

// Seam 1: the telemetry goes through the in-process adapter, which a database
// test puts in place of the application's own, keeping the rest of
// `@/infra/telemetry`:
//
//   vi.mock("@/infra/telemetry", async (importOriginal) => ({
//     ...(await importOriginal<typeof import("@/infra/telemetry")>()),
//     telemetry: (await import("@/test/telemetry")).fakeTelemetry.telemetry,
//   }));
//
// The test file reads what was warned from `fakeTelemetry`, and empties it
// before each test.
export const fakeTelemetry = createFakeTelemetry();
