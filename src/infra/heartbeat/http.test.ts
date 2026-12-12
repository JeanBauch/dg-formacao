// @vitest-environment node
import { inspect } from "node:util";
import { expect, test, type TestContext } from "vitest";
import {
  refusedWith,
  silent,
  startHeartbeatServer,
} from "@/test/heartbeat-server";
import { httpHeartbeat } from "./http";

// Seam 6 (B4.12): the heartbeat's HTTP adapter, pointed at a local server of
// the test's own. No heartbeat is reached.

// The token of the heartbeat's secret URL, made up.
const token = "tokenficticiodoheartbeat";

// A server of the test's own, closed when the test ends. The test hands its
// own `onTestFinished`, so the server closes with its own test.
async function startServer({
  onTestFinished,
}: Pick<TestContext, "onTestFinished">) {
  const server = await startHeartbeatServer();
  onTestFinished(() => server.close());
  return server;
}

test("a ping asks the heartbeat's URL with GET", async ({ onTestFinished }) => {
  const server = await startServer({ onTestFinished });

  await httpHeartbeat({
    url: `${server.url}/api/v1/heartbeat/${token}`,
  }).ping();

  expect(server.requests).toEqual([
    { method: "GET", path: `/api/v1/heartbeat/${token}` },
  ]);
});

// The URL is a secret: the provider calls it the heartbeat's secret URL.
test("a ping the heartbeat refuses rejects with the status as its code, and neither the error nor its stack names the URL", async ({
  onTestFinished,
}) => {
  const server = await startServer({ onTestFinished });
  server.answerWith(refusedWith(404));

  const outcome = await httpHeartbeat({
    url: `${server.url}/api/v1/heartbeat/${token}`,
  })
    .ping()
    .then(
      () => "resolved",
      (error: unknown) => error,
    );

  expect(outcome).toMatchObject({ name: "HeartbeatPingError", code: "404" });
  expect(outcome).not.toHaveProperty("cause");
  expect(inspect(outcome)).not.toContain(token);
});

// The test shortens the deadline, 10 s in the job, to 200 ms.
test("a ping the heartbeat never answers aborts at the deadline, with the code timeout and without the URL", async ({
  onTestFinished,
}) => {
  const server = await startServer({ onTestFinished });
  server.answerWith(silent);
  const startedAt = performance.now();

  const outcome = await httpHeartbeat({
    url: `${server.url}/api/v1/heartbeat/${token}`,
    timeoutMs: 200,
  })
    .ping()
    .then(
      () => "resolved",
      (error: unknown) => error,
    );

  const elapsed = performance.now() - startedAt;
  expect(outcome).toMatchObject({
    name: "HeartbeatPingError",
    code: "timeout",
  });
  expect(outcome).not.toHaveProperty("cause");
  expect(inspect(outcome)).not.toContain(token);
  expect(elapsed).toBeGreaterThan(190);
  expect(elapsed).toBeLessThan(2_000);
});

test("a ping whose connection is refused rejects with the code network and without the URL", async () => {
  // The address of a server that has closed: nobody listens on its port.
  const server = await startHeartbeatServer();
  await server.close();

  const outcome = await httpHeartbeat({
    url: `${server.url}/api/v1/heartbeat/${token}`,
  })
    .ping()
    .then(
      () => "resolved",
      (error: unknown) => error,
    );

  expect(outcome).toMatchObject({
    name: "HeartbeatPingError",
    code: "network",
  });
  expect(outcome).not.toHaveProperty("cause");
  expect(inspect(outcome)).not.toContain(token);
});
