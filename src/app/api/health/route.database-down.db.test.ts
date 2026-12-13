import { afterAll, describe, expect, test, vi } from "vitest";
import { createFakeSentryTransport } from "@/infra/telemetry/fake";
import { startErrorReporting } from "@/infra/telemetry/sentry";
import { printedDuring } from "@/test/console";
import { logged, logRecordsIn } from "@/test/log";
import { GET } from "./route";

// The configuration is read when the code under test loads, so it is set before
// the imports run, and restored after the file: the database is put out of
// reach, as one the container does not have, and the error reporting gets a
// fictitious DSN, whose address the fake transport takes the place of.
await vi.hoisted(async () => {
  const { testDatabase } = await import("@/test/db/test-database");
  vi.stubEnv("DATABASE_URL", `${testDatabase.appUrl}_inexistente`);
  vi.stubEnv("SENTRY_DSN", "http://chaveficticia@localhost:9/1");
});

// Seam 2: the health check's route, in the process, with a query that fails,
// with the application's own log and error reporting. Of Next.js, only
// `connection()` is swapped, which has a request to wait for only on the
// server.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));

afterAll(() => {
  vi.unstubAllEnvs();
});

describe("the health check, with the database out of reach (B3.1)", () => {
  test("answers 503 with no detail, not cached", async () => {
    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  // The failure goes by its name and the database's code, never its message.
  test("logs the failure by its name and code", async () => {
    const { printed } = await printedDuring(() => GET());

    expect(logRecordsIn(printed)).toContainEqual(
      logged("health-check-failed", { error: "PostgresError (3D000)" }),
    );
    expect(printed).not.toContain("does not exist");
  });

  // One event per call would spend the month's quota during a fall.
  test("sends no event to Sentry", async () => {
    const fake = createFakeSentryTransport();
    const reporting = startErrorReporting(fake.transport);

    const response = await GET();
    // Sends what was waiting.
    await reporting.shutdown();

    expect(response.status).toBe(503);
    expect(fake.events).toEqual([]);
  });
});
