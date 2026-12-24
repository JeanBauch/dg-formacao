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
import { currentUser, headerSession } from "@/data/auth";
import { printedDuring } from "@/test/console";
import { logged, logRecordsIn } from "@/test/log";
import { statementsSentDuring } from "@/test/db/statements";
import { connect, testDatabase } from "@/test/db/test-database";
import { serveRequestWith, signedInHolder } from "@/test/request";
import { inOneServerRender } from "@/test/server-render";
import { signedInStaff } from "@/test/staff";

// Seam 2: the session as the site's header reads it (C3.2, C3.4, NF-C1,
// NF-C2), over the test database, as the application role. Of Next.js, only
// `headers()` is swapped, by the helper of seam 2, which hands the cookie of a
// real session. This file reads the rows and cleans up as the migrations
// role, which owns the tables.
vi.mock("next/headers", () => import("@/test/request"));

const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events cascade`;
});

afterAll(async () => {
  await owner.end();
});

describe("the header's session of a visitor (NF-C1)", () => {
  test("without any cookie, is the visitor's, and the database gets no statement", async () => {
    serveRequestWith(null);

    const { result, statements } = await statementsSentDuring(() =>
      inOneServerRender([headerSession]),
    );

    expect(result).toEqual(["visitor"]);
    expect(statements).toEqual([]);
  });

  test("with cookies that hold no session's, is the visitor's, and the database gets no statement", async () => {
    serveRequestWith("preferencia=1; outro=abc");

    const { result, statements } = await statementsSentDuring(() =>
      inOneServerRender([headerSession]),
    );

    expect(result).toEqual(["visitor"]);
    expect(statements).toEqual([]);
  });
});

// A statement that reads the session table.
function readsSession(statement: string) {
  return /\bfrom "app"\."session"/.test(statement);
}

describe("the header's session of a person signed in, in one render (NF-C2)", () => {
  test("with the header and the user's page asking for the session, the database gets one read of it", async () => {
    const holder = await signedInHolder();
    serveRequestWith(holder.cookie);

    const { result, statements } = await statementsSentDuring(() =>
      inOneServerRender<unknown>([headerSession, currentUser]),
    );

    expect(result).toEqual([
      "signed-in",
      { name: "Maria Fictícia", email: holder.email, emailVerified: false },
    ]);
    expect(statements.filter(readsSession)).toHaveLength(1);
  });
});

describe("the header's session of each account (C3.2)", () => {
  test("of a holder, is a signed-in person's, with no backoffice", async () => {
    const holder = await signedInHolder();
    serveRequestWith(holder.cookie);

    expect(await inOneServerRender([headerSession])).toEqual(["signed-in"]);
  });

  test.each(["instructor", "admin", "instructor,admin"] as const)(
    "of a staff account of the role field %s, is the staff's, with the backoffice",
    async (roleField) => {
      const staff = await signedInStaff(roleField);
      serveRequestWith(staff.cookie);

      expect(await inOneServerRender([headerSession])).toEqual(["staff"]);
    },
  );

  test("for the cookie of a session the database no longer has, is the visitor's", async () => {
    const holder = await signedInHolder();
    await owner`delete from app.session where user_id = ${holder.userId}`;
    serveRequestWith(holder.cookie);

    expect(await inOneServerRender([headerSession])).toEqual(["visitor"]);
  });
});

// A staff session lasts at most 12 hours, counted from its creation (A4.9).
// The session here begins at 2026-11-24T13:05:30Z, and its 12 hours end at
// 2026-11-25T01:05:30Z.
describe("the header's session of a staff session past its 12 hours (C3.2)", () => {
  // Only Date is faked: the database driver keeps its real timers.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T13:05:30.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("at its 12th hour, is still the staff's", async () => {
    const staff = await signedInStaff("admin");
    vi.setSystemTime(new Date("2026-11-25T01:05:30.000Z"));
    serveRequestWith(staff.cookie);

    expect(await inOneServerRender([headerSession])).toEqual(["staff"]);
  });

  test("a second later, when it must sign in again, is a signed-in person's, with no backoffice", async () => {
    const staff = await signedInStaff("admin");
    vi.setSystemTime(new Date("2026-11-25T01:05:31.000Z"));
    serveRequestWith(staff.cookie);

    expect(await inOneServerRender([headerSession])).toEqual(["signed-in"]);
  });
});

describe("the header's session when the database fails the session read (C3.4)", () => {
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

  test("is the visitor's, and the failure goes to the log by its name and code, without the session's token (RNF-OBS-01)", async () => {
    const { result, printed } = await printedDuring(() =>
      inOneServerRender([headerSession]),
    );

    expect(result).toEqual(["visitor"]);
    expect(logRecordsIn(printed)).toContainEqual(
      logged("session-read-failed", { error: "APIError (42501)" }),
    );
    expect(printed).not.toContain(token);
  });
});
