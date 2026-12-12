import { v7 as uuidv7 } from "uuid";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { deleteExpiredRateLimitRows } from "@/data/auth";
import { statementsSentDuring } from "@/test/db/statements";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";

// Seam 2: the auth module's public interface, over the test database, as the
// application role. This file writes and reads the counters and cleans up as
// the migrations role, which owns the tables.
const owner = connect(testDatabase.migrationsUrl);

// The instant each test runs at. Only Date is faked: the database driver
// keeps its real timers, and the rate limit writes its counters' time, in
// milliseconds since the epoch, through Date.
const instant = new Date("2026-11-24T13:05:30.000Z");

beforeEach(async () => {
  await owner`truncate app.rate_limit`;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(instant);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await owner.end();
});

// The counter of the rate limit of a new IP on this route, whose last request
// was this many seconds before the instant. Its key is the one Better Auth
// writes, the IP and the route.
async function counterFrom(route: string, secondsAgo: number) {
  const key = `${nextTestIp()}|${route}`;
  await owner`
    insert into app.rate_limit (id, key, count, last_request)
    values (${uuidv7()}, ${key}, 1, ${instant.getTime() - secondsAgo * 1000})`;
  return key;
}

// The keys of the counters left, in order.
async function counterKeys() {
  const rows = await owner<{ key: string }[]>`
    select key from app.rate_limit order by key`;
  return rows.map(({ key }) => key);
}

// The counters on routes of each window: the sign-in's and the password reset
// request's rules last 60 s (A2.11, A3.8), the longest, and the session's
// read falls under Better Auth's default rule, of 10 s.
async function countersOnEveryWindow() {
  const kept = [
    await counterFrom("/sign-in/email", 59),
    await counterFrom("/request-password-reset", 59),
    await counterFrom("/get-session", 59),
  ];
  await counterFrom("/sign-in/email", 61);
  await counterFrom("/request-password-reset", 61);
  await counterFrom("/get-session", 61);
  return kept.sort();
}

describe("the cleanup of the rate limit (A2.21)", () => {
  test("deletes the counters whose last request is older than the longest window, 60 s, on the routes of 60 s and of 10 s, and keeps the rest", async () => {
    const kept = await countersOnEveryWindow();

    const deleted = await deleteExpiredRateLimitRows();

    expect(deleted).toBe(3);
    expect(await counterKeys()).toEqual(kept);
  });

  test("run again, deletes nothing and changes nothing", async () => {
    await countersOnEveryWindow();
    await deleteExpiredRateLimitRows();
    const before = await owner`select * from app.rate_limit order by key`;

    const deleted = await deleteExpiredRateLimitRows();

    expect(deleted).toBe(0);
    expect(await owner`select * from app.rate_limit order by key`).toEqual(
      before,
    );
  });
});

describe("the cleanup's statements (NF-B1, NF-6)", () => {
  test("are the same single statement, with the same values, with 2 and with 20 counters due, never one per counter", async () => {
    for (let row = 0; row < 2; row += 1) await counterFrom("/get-session", 61);
    const two = await statementsSentDuring(() => deleteExpiredRateLimitRows());
    for (let row = 0; row < 20; row += 1) await counterFrom("/get-session", 61);
    const twenty = await statementsSentDuring(() =>
      deleteExpiredRateLimitRows(),
    );

    expect([two.result, twenty.result]).toEqual([2, 20]);
    expect(two.statements).toHaveLength(1);
    expect(twenty.statements).toEqual(two.statements);
    expect(twenty.values).toEqual(two.values);
  });
});
