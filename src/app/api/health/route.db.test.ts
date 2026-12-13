import { afterAll, describe, expect, test, vi } from "vitest";
import { statementsSentDuring } from "@/test/db/statements";
import { GET } from "./route";

// The configuration is read when the code under test loads, so the commit of a
// deploy, a fictitious one built by repetition, is set before the imports run,
// and restored after the file.
const commit = vi.hoisted(() => {
  const value = "fedcba98".repeat(5);
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", value);
  return value;
});

// Seam 2: the health check's route, in the process, over the test database, as
// the application role. Of Next.js, only `connection()` is swapped, which has a
// request to wait for only on the server.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));

afterAll(() => {
  vi.unstubAllEnvs();
});

describe("the health check, with the database answering (B3.1)", () => {
  test("answers 200 with the environment and the release", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      environment: "ci",
      release: commit,
    });
  });

  // NF-B2: one query per request, and no read of a session.
  test("sends the database one query, and nothing else", async () => {
    const { result, statements } = await statementsSentDuring(() => GET());

    expect(result.status).toBe(200);
    expect(statements).toEqual(["select 1"]);
  });

  // A cached answer would hide a fall from the monitor and the pipeline.
  test("is not cached", async () => {
    const response = await GET();

    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
