import { once } from "node:events";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

// A server of the test's own in the database's place, which takes the first
// connection and never says a word, and closes every later one at once, the one
// the driver would open to cancel a query included.
const held: Socket[] = [];
let connections = 0;
const muteServer = createServer((socket) => {
  connections += 1;
  if (connections === 1) held.push(socket);
  else socket.destroy();
});

// The client reads its address when it loads, so the code under test is
// imported once the server listens.
let checkDatabase: typeof import("./check-database").checkDatabase;
let client: typeof import("./client").db.$client;

beforeAll(async () => {
  muteServer.listen(0, "127.0.0.1");
  await once(muteServer, "listening");
  const { port } = muteServer.address() as AddressInfo;
  vi.stubEnv("DATABASE_URL", `postgresql://dg_app:dg_app@127.0.0.1:${port}/db`);
  ({ checkDatabase } = await import("./check-database"));
  client = (await import("./client")).db.$client;
});

afterAll(async () => {
  await client?.end({ timeout: 0 });
  for (const socket of held) socket.destroy();
  muteServer.close();
  vi.unstubAllEnvs();
});

// Without a deadline of its own, the query would wait the driver's 30 s for a
// connection, past the test's 10 s.
test("gives up at its deadline on a database that never answers", async () => {
  const startedAt = Date.now();

  // 57014: Postgres's code for a canceled statement, which the driver gives
  // the query it takes back.
  await expect(checkDatabase(500)).rejects.toMatchObject({ code: "57014" });

  expect(Date.now() - startedAt).toBeLessThan(3000);
}, 10_000);
