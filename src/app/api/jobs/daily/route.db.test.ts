import { randomUUID } from "node:crypto";
import { v7 as uuidv7 } from "uuid";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { testBaseUrl } from "@/test/base-url";
import { statementsSentDuring } from "@/test/db/statements";
import { connect, testDatabase } from "@/test/db/test-database";
import {
  pinged,
  refusedWith,
  startHeartbeatServer,
} from "@/test/heartbeat-server";
import { nextTestIp } from "@/test/ip";
import { signUp } from "@/test/sign-up";
import { staffUser } from "@/test/staff";
import { fakeTelemetry } from "@/test/telemetry";
import { GET, maxDuration } from "./route";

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

// Seam 6: the job's heartbeat is the HTTP adapter, pointed at a local server
// of the test's own, whose address is known once it listens. No heartbeat is
// reached.
const heartbeatUrl = vi.hoisted(() => ({ current: "" }));
vi.mock("@/infra/heartbeat", async () => {
  const { httpHeartbeat } = await import("@/infra/heartbeat/http");
  return {
    dailyJobHeartbeat: {
      ping: () => httpHeartbeat({ url: heartbeatUrl.current }).ping(),
    },
  };
});

const owner = connect(testDatabase.migrationsUrl);
let startedHeartbeat:
  Awaited<ReturnType<typeof startHeartbeatServer>> | undefined;

beforeAll(async () => {
  startedHeartbeat = await startHeartbeatServer();
  heartbeatUrl.current = `${startedHeartbeat.url}/api/v1/heartbeat/tokenficticio`;
});

// The local heartbeat, once it listens.
function heartbeat() {
  if (startedHeartbeat === undefined) {
    throw new Error("The test's heartbeat server did not start");
  }
  return startedHeartbeat;
}

beforeEach(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events, app.job_runs cascade`;
  fakeTelemetry.warnings.length = 0;
  fakeTelemetry.errors.length = 0;
  heartbeat().requests.length = 0;
  heartbeat().answerWith(pinged);
});

afterAll(async () => {
  try {
    await startedHeartbeat?.close();
  } finally {
    vi.unstubAllEnvs();
    await owner.end();
  }
});

// The runs the record keeps, oldest first.
async function jobRuns() {
  return owner<
    {
      job: string;
      status: string;
      details: unknown;
      startedAt: Date;
      finishedAt: Date;
    }[]
  >`
    select job, status, details, started_at as "startedAt",
      finished_at as "finishedAt"
    from app.job_runs order by started_at, id`;
}

// The pings the heartbeat got.
function pings() {
  return heartbeat().requests.map(({ method }) => method);
}

// A call of the route, as Vercel's cron makes it, with this Authorization
// header, or with none.
function callJob(authorization?: string) {
  return GET(
    new Request(`${testBaseUrl}/api/jobs/daily`, {
      headers: authorization === undefined ? {} : { authorization },
    }),
  );
}

// Back-dates the account's creation: created this long ago, a Postgres
// interval on the database's clock.
async function backDate(userId: string, age: string) {
  await owner`
    update app."user" set created_at = now() - ${age}::interval
    where id = ${userId}`;
}

// The account as a sign-up that died before the holder's profile leaves it,
// created this long ago.
async function leaveWithoutHolderProfile(userId: string, age: string) {
  await owner`delete from app.profiles where user_id = ${userId}`;
  await backDate(userId, age);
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
  await leaveWithoutHolderProfile(userId, "24 hours 1 minute");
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
    expect(await jobRuns()).toEqual([]);
    expect(pings()).toEqual([]);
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
});

describe("the record of a run and the heartbeat (B4.12)", () => {
  test("a run whose steps all go well records one succeeded row, with the counts and the database's size, and pings the heartbeat once", async () => {
    await dueRows();
    const startedBefore = new Date();

    const response = await callJob(`Bearer ${secret}`);

    expect(response.status).toBe(200);
    const runs = await jobRuns();
    expect(runs).toEqual([
      {
        job: "daily",
        status: "succeeded",
        details: {
          usersWithoutHolderProfile: 1,
          expiredRateLimitRows: 1,
          securityEvents: 1,
          databaseSizeBytes: expect.any(Number) as unknown,
          failedSteps: [],
        },
        startedAt: expect.any(Date) as unknown,
        finishedAt: expect.any(Date) as unknown,
      },
    ]);
    const [{ details, startedAt, finishedAt }] = runs;
    expect(
      (details as { databaseSizeBytes: number }).databaseSizeBytes,
    ).toBeGreaterThan(0);
    expect(startedAt.getTime()).toBeGreaterThanOrEqual(startedBefore.getTime());
    expect(finishedAt.getTime()).toBeGreaterThanOrEqual(startedAt.getTime());
    expect(pings()).toEqual(["GET"]);
    expect(fakeTelemetry.errors).toEqual([]);
  });

  // The application role loses the right to delete the rate limit's
  // counters, so the second cleanup fails in the database.
  test("when a cleanup fails, the others still run; the run is recorded failed with that step, its event goes to the error reporting, the heartbeat gets no ping, and the route answers 500", async ({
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
    expect(await remaining(due)).toEqual({ account: 0, counter: 1, event: 0 });
    expect(await jobRuns()).toEqual([
      expect.objectContaining({
        status: "failed",
        details: {
          usersWithoutHolderProfile: 1,
          expiredRateLimitRows: null,
          securityEvents: 1,
          databaseSizeBytes: expect.any(Number) as unknown,
          failedSteps: ["expired-rate-limit-rows"],
        },
      }),
    ]);
    expect(fakeTelemetry.errors).toEqual([
      {
        event: "daily-job-expired-rate-limit-rows-failed",
        error: expect.any(Error) as unknown,
      },
    ]);
    expect(pings()).toEqual([]);
  });

  // The application role loses the right to insert in the record of runs, so
  // the record fails in the database after every step went well.
  test("when the record of the run fails, the route answers 500, the failure goes to the error reporting as the job's, and the heartbeat gets no ping", async ({
    onTestFinished,
  }) => {
    await dueRows();
    await owner`revoke insert on app.job_runs from dg_app`;
    onTestFinished(async () => {
      await owner`grant insert on app.job_runs to dg_app`;
    });

    const response = await callJob(`Bearer ${secret}`);

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("");
    expect(fakeTelemetry.errors).toEqual([
      { event: "daily-job-failed", error: expect.any(Error) as unknown },
    ]);
    expect(pings()).toEqual([]);
  });

  // The cleanups went well: the monitor alerts later, for the missing ping.
  test("when the heartbeat refuses the ping, the route still answers 200, the run stays succeeded, and the failure goes to the error reporting under its own event", async () => {
    await dueRows();
    heartbeat().answerWith(refusedWith(503));

    const response = await callJob(`Bearer ${secret}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      usersWithoutHolderProfile: 1,
      expiredRateLimitRows: 1,
      securityEvents: 1,
    });
    expect(await jobRuns()).toEqual([
      expect.objectContaining({ status: "succeeded" }),
    ]);
    expect(pings()).toEqual(["GET"]);
    expect(fakeTelemetry.errors).toEqual([
      {
        event: "daily-job-heartbeat-failed",
        error: expect.objectContaining({
          name: "HeartbeatPingError",
          code: "503",
        }) as unknown,
      },
    ]);
  });

  test("run twice in the same day, the second run deletes nothing more, and each run is recorded and pings the heartbeat", async () => {
    const due = await dueRows();

    await callJob(`Bearer ${secret}`);
    const second = await callJob(`Bearer ${secret}`);

    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({
      usersWithoutHolderProfile: 0,
      expiredRateLimitRows: 0,
      securityEvents: 0,
    });
    expect(await remaining(due)).toEqual({ account: 0, counter: 0, event: 0 });
    expect(
      (await jobRuns()).map(({ status, details }) => ({ status, details })),
    ).toEqual([
      {
        status: "succeeded",
        details: expect.objectContaining({
          usersWithoutHolderProfile: 1,
          expiredRateLimitRows: 1,
          securityEvents: 1,
        }) as unknown,
      },
      {
        status: "succeeded",
        details: expect.objectContaining({
          usersWithoutHolderProfile: 0,
          expiredRateLimitRows: 0,
          securityEvents: 0,
        }) as unknown,
      },
    ]);
    expect(pings()).toEqual(["GET", "GET"]);
  });
});

// The time the platform gives the job's function, in milliseconds: the route's
// own `maxDuration`, the Hobby plan's 300 s (NF-B1). No limit is measured on
// the machine that writes the test.
const platformLimitMs = maxDuration * 1000;

// How many accounts the job must delete in one run (B4.13): more than the
// 65,535 values Postgres takes in one statement.
const abandonedCount = 70_000;

// Every row of the accounts and of what the database deletes with them, table
// by table: the accounts, their sessions, login identities, profiles and
// consents. With ids, only those accounts' rows.
async function accountRows(ids?: string[]) {
  const whereIn = (column: string) =>
    ids === undefined
      ? owner``
      : owner`where ${owner(column)} in ${owner(ids)}`;
  return {
    users: await owner`select * from app."user" ${whereIn("id")} order by id`,
    sessions:
      await owner`select * from app.session ${whereIn("user_id")} order by id`,
    loginIdentities:
      await owner`select * from app.account ${whereIn("user_id")} order by id`,
    profiles:
      await owner`select * from app.profiles ${whereIn("user_id")} order by id`,
    consents:
      await owner`select * from app.consents ${whereIn("user_id")} order by id`,
  };
}

// Writes this many accounts in one statement, from generate_series, as the
// migrations role: fictitious e-mails of a domain reserved for documentation,
// `<prefix>-<n>@example.com`, created 24 hours and 1 minute ago, with no
// profile.
async function insertAccountsWithoutProfile(prefix: string, howMany: number) {
  await owner`
    insert into app."user" (id, name, email, role, created_at)
    select gen_random_uuid()::text, 'Conta Fictícia',
      ${prefix}::text || '-' || n || '@example.com', 'user',
      now() - interval '24 hours 1 minute'
    from generate_series(1, ${howMany}) as n`;
}

describe("the daily job with 70,000 accounts without the holder's profile (B4.13, NF-B1)", () => {
  // The statements the job sent in the run with 2 accounts due, and the
  // accounts that must stay.
  let statementsWithTwo: string[] = [];
  let stayingIds: string[] = [];

  // Outside the test's time, under the same limit: the job runs once with 2
  // accounts due, then the 70,000 accounts and those that stay are written.
  // The accounts take two statements, one that writes the accounts and one
  // that writes a password login identity for each. That is what an account
  // its sign-up left behind has: the sign-up's hook writes the profile and the
  // consents together.
  //
  // The recent account is an hour short of the grace, a margin the setup's
  // and the test's limits together, 600 s, cannot use up. The sign-ups' own
  // counters of the rate limit are deleted once written: they expire 60 s
  // after the sign-ups, and the test expects the job to find no expired
  // counter, whatever time the setup took.
  beforeEach(async () => {
    await insertAccountsWithoutProfile("duas", 2);
    const two = await statementsSentDuring(() => callJob(`Bearer ${secret}`));
    expect(await two.result.json()).toMatchObject({
      usersWithoutHolderProfile: 2,
    });
    statementsWithTwo = two.statements;

    const withProfile = await signUp(
      `titular-${randomUUID()}@example.com`,
      "senha-de-teste-1",
    );
    await backDate(withProfile.userId, "24 hours 1 minute");
    const staff = await staffUser("admin");
    await leaveWithoutHolderProfile(staff.userId, "24 hours 1 minute");
    const recent = await signUp(
      `titular-${randomUUID()}@example.com`,
      "senha-de-teste-1",
    );
    await leaveWithoutHolderProfile(recent.userId, "23 hours");
    stayingIds = [withProfile.userId, staff.userId, recent.userId];
    await owner`delete from app.rate_limit`;

    await insertAccountsWithoutProfile("abandonada", abandonedCount);
    await owner`
      insert into app.account
        (id, account_id, provider_id, user_id, password, updated_at)
      select gen_random_uuid()::text, id, 'credential', id, 'hash-ficticio',
        now()
      from app."user" where email like 'abandonada-%@example.com'`;
  }, platformLimitMs);

  test(
    "deletes them all, with their login identities, in the same statements as with 2, keeps the account with the holder's profile, the staff account and the recent one, and records the run",
    { timeout: platformLimitMs },
    async () => {
      const [written] = await owner<{ abandoned: number; logins: number }[]>`
        select
          (select count(*)::int from app."user"
            where email like 'abandonada-%@example.com') as abandoned,
          (select count(*)::int from app.account a join app."user" u
            on u.id = a.user_id
            where u.email like 'abandonada-%@example.com') as logins`;
      expect(written).toEqual({
        abandoned: abandonedCount,
        logins: abandonedCount,
      });
      const staying = await accountRows(stayingIds);

      const run = await statementsSentDuring(() => callJob(`Bearer ${secret}`));

      expect(run.result.status).toBe(200);
      expect(await run.result.json()).toEqual({
        usersWithoutHolderProfile: abandonedCount,
        expiredRateLimitRows: 0,
        securityEvents: 0,
      });
      // Only the three accounts that stay, unchanged, and their rows are
      // left: none of the 70,000, nor any of their login identities.
      expect(await accountRows()).toEqual(staying);
      // The statements' text only: the record of runs sends the run's times.
      expect(run.statements).toEqual(statementsWithTwo);
      expect(
        (await jobRuns()).map(({ status, details }) => ({ status, details })),
      ).toEqual([
        {
          status: "succeeded",
          details: expect.objectContaining({
            usersWithoutHolderProfile: 2,
          }) as unknown,
        },
        {
          status: "succeeded",
          details: expect.objectContaining({
            usersWithoutHolderProfile: abandonedCount,
            failedSteps: [],
          }) as unknown,
        },
      ]);
    },
  );
});
