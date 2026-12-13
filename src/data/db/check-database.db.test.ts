import { once } from "node:events";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

// A server of the test's own in the database's place, which takes every
// connection and never says a word.
const held: Socket[] = [];
const muteServer = createServer((socket) => {
  held.push(socket);
});

// The configuration, which holds the client's address, is read when the first
// module that uses it loads, so the code under test and the log are imported
// once the server listens.
let checkDatabase: typeof import("./check-database").checkDatabase;
let client: typeof import("./client").db.$client;
let loggable: typeof import("@/infra/telemetry/logger").loggable;

beforeAll(async () => {
  muteServer.listen(0, "127.0.0.1");
  await once(muteServer, "listening");
  const { port } = muteServer.address() as AddressInfo;
  vi.stubEnv("DATABASE_URL", `postgresql://dg_app:dg_app@127.0.0.1:${port}/db`);
  ({ checkDatabase } = await import("./check-database"));
  client = (await import("./client")).db.$client;
  ({ loggable } = await import("@/infra/telemetry/logger"));
});

afterAll(async () => {
  await client?.end({ timeout: 0 });
  for (const socket of held) socket.destroy();
  muteServer.close();
  vi.unstubAllEnvs();
});

// Without a deadline of its own, the query would wait the driver's 30 s for a
// connection, past the test's 10 s.
test("gives up at its deadline on a database that never answers, with a failure the log reads by name", async () => {
  const startedAt = Date.now();

  const error = await checkDatabase(500).catch((failure: unknown) => failure);

  expect(Date.now() - startedAt).toBeLessThan(3000);
  expect(loggable(error)).toBe("DatabaseCheckTimeout");
});

// The check leaves its query behind, which fails once the client is closed:
// the last test of the file, as nothing answers after that.
test("the query it left behind fails later with no unhandled rejection", async () => {
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  try {
    await checkDatabase(200).catch(() => undefined);

    await client.end({ timeout: 0 });
    // Node reports an unhandled rejection once the microtasks run out.
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(unhandled).not.toHaveBeenCalled();
  } finally {
    process.off("unhandledRejection", unhandled);
  }
});
