import { expect, test } from "vitest";
import { checkDatabase } from "./check-database";
import { db } from "./client";

// The size of the app client's pool: the driver's default, which the client
// keeps.
const poolSize = 10;

// The pool the whole application shares, full of the queries of other requests:
// the health check's query waits behind one of them, on its connection. At the
// deadline, the check stops waiting and leaves that connection alone, so the
// other request's query still gets its answer.
test("with every connection of the app's pool busy, gives up at its deadline and every other query still succeeds", async () => {
  // Opens every connection first, so each query below gets one of its own.
  await Promise.all(
    Array.from({ length: poolSize }, () => db.$client`select 1`),
  );
  const others = Array.from({ length: poolSize }, () =>
    db.$client`select pg_sleep(1.2)`.then(() => "answered"),
  );

  const startedAt = Date.now();
  await expect(checkDatabase(300)).rejects.toMatchObject({
    name: "DatabaseCheckTimeout",
  });
  const elapsed = Date.now() - startedAt;

  expect(elapsed).toBeLessThan(1000);
  expect(await Promise.allSettled(others)).toEqual(
    Array.from({ length: poolSize }, () => ({
      status: "fulfilled",
      value: "answered",
    })),
  );
}, 10_000);
