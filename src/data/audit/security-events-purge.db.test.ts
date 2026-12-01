import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { purgeSecurityEvents } from "@/data/audit";
import { statementsSentDuring } from "@/test/db/statements";
import { connect, testDatabase } from "@/test/db/test-database";

// Seam 2: the audit module's public interface, over the test database, as the
// application role. This file writes and reads the rows and cleans up as the
// migrations role, which owns the tables.
const owner = connect(testDatabase.migrationsUrl);

beforeEach(async () => {
  await owner`truncate app.security_events`;
});

afterAll(async () => {
  await owner.end();
});

// A row of the security log whose first occurrence was this long ago, a
// Postgres interval counted back from the database's clock, as in
// "6 months 1 day". Its key is its own, so each call adds a row.
async function eventFrom(age: string) {
  const id = uuidv7();
  await owner`
    insert into app.security_events
      (id, event, route, first_at, last_at, dedupe_key)
    values (${id}, 'sign_in_succeeded', '/sign-in/email',
      now() - ${age}::interval, now() - ${age}::interval, ${id})`;
  return id;
}

// The ids of the rows of the security log.
async function eventIds() {
  const rows = await owner<{ id: string }[]>`
    select id from app.security_events order by id`;
  return rows.map(({ id }) => id);
}

describe("the purge of the security log (A5.7)", () => {
  test("deletes the events of 6 months and 1 day ago, keeps those of 6 months less 1 day, and says how many it deleted", async () => {
    await eventFrom("6 months 1 day");
    await eventFrom("6 months 1 day");
    const kept = await eventFrom("6 months -1 day");

    const deleted = await purgeSecurityEvents();

    expect(deleted).toBe(2);
    expect(await eventIds()).toEqual([kept]);
  });

  test("run again, deletes nothing and changes nothing", async () => {
    await eventFrom("6 months 1 day");
    await eventFrom("6 months -1 day");
    await purgeSecurityEvents();
    const before = await owner`select * from app.security_events order by id`;

    const deleted = await purgeSecurityEvents();

    expect(deleted).toBe(0);
    expect(await owner`select * from app.security_events order by id`).toEqual(
      before,
    );
  });
});

describe("the purge's statements (NF-6)", () => {
  test("are the same single statement with 2 and with 20 events due, never one per row", async () => {
    for (let row = 0; row < 2; row += 1) await eventFrom("6 months 1 day");
    const two = await statementsSentDuring(() => purgeSecurityEvents());
    for (let row = 0; row < 20; row += 1) await eventFrom("6 months 1 day");
    const twenty = await statementsSentDuring(() => purgeSecurityEvents());

    expect([two.result, twenty.result]).toEqual([2, 20]);
    expect(two.statements).toHaveLength(1);
    expect(twenty.statements).toEqual(two.statements);
  });
});
