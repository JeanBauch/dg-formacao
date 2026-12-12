// @vitest-environment node
import { afterEach, expect, test, vi } from "vitest";
import { startHeartbeatServer } from "@/test/heartbeat-server";

// Seam 6 (B4.12): the daily job's heartbeat, as the validated configuration
// chooses it. The configuration accepts the heartbeat's URL in production
// alone, and only in https, so the test hands the configuration it would
// validate, with the address of a local server of the test's own. No
// heartbeat is reached.

afterEach(() => {
  vi.doUnmock("@/env");
  vi.restoreAllMocks();
  vi.resetModules();
});

// The daily job's heartbeat, loaded with this heartbeat's URL, or with none.
async function loadWith(url: string | undefined) {
  vi.doMock("@/env", () => ({ env: { DAILY_JOB_HEARTBEAT_URL: url } }));
  const { dailyJobHeartbeat } = await import("./index");
  return dailyJobHeartbeat;
}

test("with the heartbeat's URL in the configuration, a ping reaches it", async ({
  onTestFinished,
}) => {
  const server = await startHeartbeatServer();
  onTestFinished(() => server.close());
  const heartbeat = await loadWith(
    `${server.url}/api/v1/heartbeat/tokenficticio`,
  );

  await heartbeat.ping();

  expect(server.requests).toEqual([
    { method: "GET", path: "/api/v1/heartbeat/tokenficticio" },
  ]);
});

test("without it, a ping sends nothing", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const heartbeat = await loadWith(undefined);

  await heartbeat.ping();

  expect(fetch).not.toHaveBeenCalled();
});
