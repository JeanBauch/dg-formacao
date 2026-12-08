import { inspect } from "node:util";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { auth, verifySession } from "@/data/auth";
import { testBaseUrl } from "@/test/base-url";
import { printedDuring } from "@/test/console";
import { logged, logRecordsIn } from "@/test/log";
import { cookiesOf } from "@/test/cookies";
import { statementsSentDuring } from "@/test/db/statements";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { serveRequestWith, signedInHolder } from "@/test/request";
import { inOneServerRender } from "@/test/server-render";
import { signedInStaff } from "@/test/staff";

// Seam 2: the session gate of the data layer, over the test database, as the
// application role. Of Next.js, only `headers()` is swapped, by the helper of
// seam 2, which hands the cookie of a real session. This file reads the rows
// and cleans up as the migrations role, which owns the tables.
vi.mock("next/headers", () => import("@/test/request"));

const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events cascade`;
});

afterAll(async () => {
  await owner.end();
});

// The session a user has in the database, as the gate should give it.
async function sessionOf(userId: string) {
  const [session] = await owner<{ id: string; created_at: Date }[]>`
    select id, created_at from app.session where user_id = ${userId}`;
  return session;
}

describe("the session gate (verifySession)", () => {
  test("gives the owner of a session their account, roles and session", async () => {
    const holder = await signedInHolder();
    serveRequestWith(holder.cookie);

    const session = await verifySession();

    const stored = await sessionOf(holder.userId);
    expect(session).toEqual({
      userId: holder.userId,
      roles: ["user"],
      emailVerified: false,
      sessionId: stored.id,
      sessionCreatedAt: stored.created_at,
    });
  });

  test("gives another holder their own account, never the first one's", async () => {
    const first = await signedInHolder();
    const other = await signedInHolder();
    serveRequestWith(other.cookie);

    const session = await verifySession();

    expect(session).toMatchObject({ userId: other.userId });
    expect(session).not.toMatchObject({ userId: first.userId });
  });

  test("gives nothing to an anonymous request", async () => {
    serveRequestWith(null);

    expect(await verifySession()).toBeNull();
  });

  test("gives nothing for the cookie of a session the database no longer has", async () => {
    const holder = await signedInHolder();
    await owner`delete from app.session where user_id = ${holder.userId}`;
    serveRequestWith(holder.cookie);

    expect(await verifySession()).toBeNull();
  });
});

describe("the session gate when the database fails the session read", () => {
  // A holder signs in, and then the application role loses the right to read
  // sessions while each test runs, so the database refuses the session read.
  let token: string;

  beforeEach(async () => {
    const holder = await signedInHolder();
    [{ token }] = await owner<{ token: string }[]>`
      select token from app.session where user_id = ${holder.userId}`;
    serveRequestWith(holder.cookie);
    await owner`revoke select on app.session from dg_app`;
  });

  afterEach(async () => {
    await owner`grant select on app.session to dg_app`;
  });

  // Next.js prints a thrown error with its causes, and the failed query's
  // error holds its values, the session's token among them.
  test("throws an error with no cause, and neither it nor the log carries the session's token (RNF-OBS-01)", async () => {
    const { result: thrown, printed } = await printedDuring(() =>
      verifySession().then(
        () => undefined,
        (error: unknown) => error,
      ),
    );

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).cause).toBeUndefined();
    expect(inspect(thrown, { depth: null })).not.toContain(token);
    expect(logRecordsIn(printed)).toContainEqual(
      logged("session-read-failed", { error: "APIError (42501)" }),
    );
    expect(printed).not.toContain(token);
  });
});

// When the session of a user expires, as the database keeps it.
async function expiryOf(userId: string) {
  const [{ expires_at }] = await owner<{ expires_at: Date }[]>`
    select expires_at from app.session where user_id = ${userId}`;
  return expires_at;
}

describe("the session gate and the daily renewal (A2.7)", () => {
  // Only Date is faked: the database driver keeps its real timers.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T13:05:30.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("leaves a session due for renewal as it is, for the HTTP read that renews its cookie too", async () => {
    const holder = await signedInHolder();
    vi.setSystemTime(new Date("2026-11-25T13:06:30.000Z"));
    serveRequestWith(holder.cookie);

    expect(await verifySession()).toMatchObject({ userId: holder.userId });
    expect(await expiryOf(holder.userId)).toEqual(
      new Date("2026-12-01T13:05:30.000Z"),
    );
  });
});

// The session row of a user, as the database keeps it.
async function sessionRowOf(userId: string) {
  return owner<{ id: string; expires_at: Date; updated_at: Date }[]>`
    select id, expires_at, updated_at from app.session
    where user_id = ${userId}`;
}

// The read of the session that renews a remembered one, as the client of a
// private page makes it over Better Auth's HTTP.
function readOverHttp(cookie: string) {
  return auth.handler(
    new Request(`${testBaseUrl}/api/auth/get-session`, {
      headers: { cookie, "x-forwarded-for": nextTestIp() },
    }),
  );
}

// The new sign-in the gate sends a staff session past its 12 hours to: the
// sign-in over Better Auth's HTTP, with "Lembrar de mim", from the browser
// that still holds the old session's cookie.
function signInAgain(
  { email, password }: { email: string; password: string },
  cookie: string,
) {
  return auth.handler(
    new Request(`${testBaseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: testBaseUrl,
        "x-forwarded-for": nextTestIp(),
        cookie,
      },
      body: JSON.stringify({ email, password, rememberMe: true }),
    }),
  );
}

// A staff session lasts at most 12 hours, counted from its creation, and the
// gate reads the account's roles from the database on each read (A4.9,
// A4.10). Each session here begins at 2026-11-24T13:05:30Z, and its 12 hours
// end at 2026-11-25T01:05:30Z.
describe("the session gate and a staff session's 12 hours (A4.9, A4.10)", () => {
  // Only Date is faked: the database driver keeps its real timers.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T13:05:30.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test.each(["instructor", "admin", "instructor,admin"] as const)(
    "of the role field %s, without 'Lembrar de mim', still gives the session at its 12th hour",
    async (roleField) => {
      const staff = await signedInStaff(roleField);
      vi.setSystemTime(new Date("2026-11-25T01:05:30.000Z"));
      serveRequestWith(staff.cookie);

      expect(await verifySession()).toMatchObject({ userId: staff.userId });
    },
  );

  test.each(["instructor", "admin", "instructor,admin"] as const)(
    "of the role field %s, without 'Lembrar de mim', must sign in again a second later, and the session stays as it was",
    async (roleField) => {
      const staff = await signedInStaff(roleField);
      const before = await sessionRowOf(staff.userId);
      vi.setSystemTime(new Date("2026-11-25T01:05:31.000Z"));
      serveRequestWith(staff.cookie);

      expect(await verifySession()).toBe("reauth");
      expect(await sessionRowOf(staff.userId)).toEqual(before);
    },
  );

  test("with 'Lembrar de mim', renewed in the database a day later, must still sign in again: its age counts from its creation", async () => {
    const staff = await signedInStaff("admin", { rememberMe: true });
    vi.setSystemTime(new Date("2026-11-25T13:06:30.000Z"));

    const renewal = await readOverHttp(staff.cookie);
    serveRequestWith(staff.cookie);

    expect(renewal.status).toBe(200);
    expect(await expiryOf(staff.userId)).toEqual(
      new Date("2026-12-02T13:06:30.000Z"),
    );
    expect(await verifySession()).toBe("reauth");
  });

  // Whoever kept a copy of the old cookie can no longer use it, nor keep it
  // alive through the session read over HTTP.
  test("with 'Lembrar de mim', past its 12 hours, ends with the new sign-in: the old cookie reads no session, and the new one's reads the new session", async () => {
    const staff = await signedInStaff("admin", { rememberMe: true });
    vi.setSystemTime(new Date("2026-11-25T02:05:30.000Z"));
    serveRequestWith(staff.cookie);
    expect(await verifySession()).toBe("reauth");

    const signIn = await signInAgain(staff, staff.cookie);

    expect(signIn.status).toBe(200);
    serveRequestWith(staff.cookie);
    expect(await verifySession()).toBeNull();
    expect(await (await readOverHttp(staff.cookie)).json()).toBeNull();
    serveRequestWith(cookiesOf(signIn));
    expect(await verifySession()).toMatchObject({ userId: staff.userId });
    expect(await sessionRowOf(staff.userId)).toHaveLength(1);
  });

  // The 12 hours are the staff's: a holder's session lasts its own time.
  test("of a holder, read 13 hours after the sign-up, still gives the holder's session", async () => {
    const holder = await signedInHolder();
    vi.setSystemTime(new Date("2026-11-25T02:05:30.000Z"));
    serveRequestWith(holder.cookie);

    expect(await verifySession()).toMatchObject({ userId: holder.userId });
  });

  // The role is read when the session is, not when it began.
  test("of a holder given a staff role after the sign-up, must sign in again past the 12 hours", async () => {
    const holder = await signedInHolder();
    await owner`update app."user" set role = 'instructor' where id = ${holder.userId}`;
    vi.setSystemTime(new Date("2026-11-25T01:05:31.000Z"));
    serveRequestWith(holder.cookie);

    expect(await verifySession()).toBe("reauth");
  });

  test("of a staff account whose role was taken back after the sign-in, gives the session past the 12 hours", async () => {
    const staff = await signedInStaff("admin");
    await owner`update app."user" set role = 'user' where id = ${staff.userId}`;
    vi.setSystemTime(new Date("2026-11-25T02:05:30.000Z"));
    serveRequestWith(staff.cookie);

    expect(await verifySession()).toMatchObject({
      userId: staff.userId,
      roles: ["user"],
    });
  });
});

// A statement that reads the session table.
function readsSession(statement: string) {
  return /\bfrom "app"\."session"/.test(statement);
}

describe("the session gate in one request (NF-1)", () => {
  test("reads the session from the database once, when three callers ask for it", async () => {
    const holder = await signedInHolder();
    serveRequestWith(holder.cookie);

    const { result: sessions, statements } = await statementsSentDuring(() =>
      inOneServerRender([verifySession, verifySession, verifySession]),
    );

    expect(sessions).toMatchObject([
      { userId: holder.userId },
      { userId: holder.userId },
      { userId: holder.userId },
    ]);
    expect(statements.filter(readsSession)).toHaveLength(1);
  });

  test("reads it again in the next request", async () => {
    const holder = await signedInHolder();
    serveRequestWith(holder.cookie);

    const { statements } = await statementsSentDuring(async () => {
      await inOneServerRender([verifySession]);
      await inOneServerRender([verifySession]);
    });

    expect(statements.filter(readsSession)).toHaveLength(2);
  });
});
