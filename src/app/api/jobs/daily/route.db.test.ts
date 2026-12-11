import { randomUUID } from "node:crypto";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";
import { testBaseUrl } from "@/test/base-url";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { signUp } from "@/test/sign-up";
import { fakeTelemetry } from "@/test/telemetry";
import { GET } from "./route";

// The configuration is read when the code under test loads, so the job's
// secret, a fictitious one built by repetition, is set before the imports run,
// and restored after the file.
const secret = vi.hoisted(() => {
  const value = "j".repeat(40);
  vi.stubEnv("CRON_SECRET", value);
  return value;
});

// Seam 2: the job's route, in the process, over the test database, as the
// application role, with the telemetry's in-process adapter. This file writes,
// reads and cleans up the rows as the migrations role, which owns the tables.
vi.mock("@/infra/telemetry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/infra/telemetry")>()),
  telemetry: (await import("@/test/telemetry")).fakeTelemetry.telemetry,
}));

const owner = connect(testDatabase.migrationsUrl);

beforeEach(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events cascade`;
  fakeTelemetry.warnings.length = 0;
  fakeTelemetry.errors.length = 0;
});

afterAll(async () => {
  await owner.end();
  vi.unstubAllEnvs();
});

// A call of the route, as Vercel's cron makes it, with this Authorization
// header, or with none.
function callJob(authorization?: string) {
  return GET(
    new Request(`${testBaseUrl}/api/jobs/daily`, {
      headers: authorization === undefined ? {} : { authorization },
    }),
  );
}

// What each cleanup has to delete: an account its sign-up left without the
// holder's profile 24 hours and 1 minute ago (A2.14), a counter of the rate
// limit whose last request was an hour ago (A2.21) and a row of the security
// log from 6 months and 1 day ago (A5.7). The sign-up's own counters and
// events are recent, so no cleanup deletes them.
async function dueRows() {
  const { userId } = await signUp(
    `titular-${randomUUID()}@example.com`,
    "senha-de-teste-1",
  );
  await owner`delete from app.profiles where user_id = ${userId}`;
  await owner`
    update app."user" set created_at = now() - '24 hours 1 minute'::interval
    where id = ${userId}`;
  const counterKey = `${nextTestIp()}|/sign-in/email`;
  await owner`
    insert into app.rate_limit (id, key, count, last_request)
    values (${uuidv7()}, ${counterKey}, 1, ${Date.now() - 3_600_000})`;
  const eventId = uuidv7();
  await owner`
    insert into app.security_events
      (id, event, route, first_at, last_at, dedupe_key)
    values (${eventId}, 'sign_in_succeeded', '/sign-in/email',
      now() - '6 months 1 day'::interval, now() - '6 months 1 day'::interval,
      ${eventId})`;
  return { userId, counterKey, eventId };
}

// Which of the due rows are still in the database.
async function remaining({
  userId,
  counterKey,
  eventId,
}: Awaited<ReturnType<typeof dueRows>>) {
  const [rows] = await owner`
    select
      (select count(*)::int from app."user" where id = ${userId}) as account,
      (select count(*)::int from app.rate_limit where key = ${counterKey})
        as counter,
      (select count(*)::int from app.security_events where id = ${eventId})
        as event`;
  return rows;
}

describe("the daily job's route (B4.11)", () => {
  test("without the Authorization header, answers 401 and runs nothing", async () => {
    const due = await dueRows();

    const response = await callJob();

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(await remaining(due)).toEqual({ account: 1, counter: 1, event: 1 });
    expect(fakeTelemetry.errors).toEqual([]);
  });

  test("with a wrong Bearer, answers 401 and runs nothing", async () => {
    const due = await dueRows();

    const response = await callJob(`Bearer ${"k".repeat(40)}`);

    expect(response.status).toBe(401);
    expect(await remaining(due)).toEqual({ account: 1, counter: 1, event: 1 });
  });

  test("with the right Bearer, runs the three cleanups and answers 200 with what each deleted", async () => {
    const due = await dueRows();

    const response = await callJob(`Bearer ${secret}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      usersWithoutHolderProfile: 1,
      expiredRateLimitRows: 1,
      securityEvents: 1,
    });
    expect(await remaining(due)).toEqual({ account: 0, counter: 0, event: 0 });
  });

  // The application role loses the right to delete the rate limit's
  // counters, so the second cleanup fails in the database.
  test("when a cleanup fails, stops there, reports the failure and answers 500", async ({
    onTestFinished,
  }) => {
    const due = await dueRows();
    await owner`revoke delete on app.rate_limit from dg_app`;
    onTestFinished(async () => {
      await owner`grant delete on app.rate_limit to dg_app`;
    });

    const response = await callJob(`Bearer ${secret}`);

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("");
    expect(await remaining(due)).toEqual({ account: 0, counter: 1, event: 1 });
    expect(fakeTelemetry.errors).toEqual([
      { event: "daily-job-failed", error: expect.any(Error) as unknown },
    ]);
  });
});
