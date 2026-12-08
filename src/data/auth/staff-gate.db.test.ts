import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  test,
  vi,
} from "vitest";
import { auth, requireStaff } from "@/data/auth";
import { testBaseUrl } from "@/test/base-url";
import { printedDuring } from "@/test/console";
import { logged, logRecordsIn } from "@/test/log";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { serveRequestWith, signedInHolder } from "@/test/request";
import { signedInStaff } from "@/test/staff";

// Seam 2: the staff gate of the data layer, over the test database, as the
// application role. Of Next.js, only `headers()` is swapped, by the helper of
// seam 2, which hands the cookie of a real session and the client's IP and
// user agent. The accounts are RBAC.md's three users, plus one staff account
// per role. This file reads the rows and cleans up as the migrations role,
// which owns the tables.
vi.mock("next/headers", () => import("@/test/request"));

const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events cascade`;
});

beforeEach(async () => {
  await owner`truncate app.security_events`;
});

afterAll(async () => {
  await owner.end();
});

const userAgent = "Mozilla/5.0 (Navegador Fictício)";

// The refusals in the security log, oldest first. The sign-in of a staff
// account adds a row of its own, which is not the gate's.
function refusals() {
  return owner<
    {
      event: string;
      user_id: string | null;
      ip: string | null;
      user_agent: string | null;
      route: string;
      details: unknown;
      count: number;
    }[]
  >`
    select event, user_id, ip, user_agent, route, details, count
    from app.security_events where event = 'access_denied'
    order by first_at, id`;
}

// The route a refusal names in the security log is a pattern of its closed list
// (A5.13): a route the list lacks is recorded as "other". So the gate takes
// only a backoffice route of that list, and a misspelt one fails the
// typecheck, which checks this file.
describe("the route the staff gate serves", () => {
  test("is a backoffice route of the security log's list: a misspelt one or another area's is refused by the typecheck", () => {
    type GateRequest = Parameters<typeof requireStaff>[0];

    expectTypeOf<{ route: "/backoffice" }>().toExtend<GateRequest>();
    expectTypeOf<{
      route: "/backoffice/equipe/convite";
    }>().toExtend<GateRequest>();
    expectTypeOf<{ route: "/backofice" }>().not.toExtend<GateRequest>();
    expectTypeOf<{ route: "/conta" }>().not.toExtend<GateRequest>();
  });
});

describe("the staff gate for an account with no staff role (A4.7)", () => {
  test("answers not found, and the security log gains a refusal with the 404, the account, the full IP and the user agent", async () => {
    const holder = await signedInHolder();
    const ip = nextTestIp();
    serveRequestWith(holder.cookie, { ip, userAgent });

    expect(await requireStaff({ route: "/backoffice" })).toEqual({
      status: "not_found",
    });
    expect(await refusals()).toEqual([
      {
        event: "access_denied",
        user_id: holder.userId,
        ip,
        user_agent: userAgent,
        route: "/backoffice",
        details: { status: 404 },
        count: 1,
      },
    ]);
  });
});

// A visitor without a session is taken to the sign-in (A4.7), and the refusals
// of a request with no session never reach the security log: only those of an
// authenticated session do (A5.1, A5.5).
describe("the staff gate for a request without a session (A4.7, A5.5)", () => {
  test("answers signed out to an anonymous request, and records nothing", async () => {
    serveRequestWith(null, { ip: nextTestIp(), userAgent });

    expect(await requireStaff({ route: "/backoffice" })).toEqual({
      status: "signed_out",
    });
    expect(await refusals()).toEqual([]);
  });

  test("answers signed out to the cookie of a session the database no longer has, and records nothing", async () => {
    const holder = await signedInHolder();
    await owner`delete from app.session where user_id = ${holder.userId}`;
    serveRequestWith(holder.cookie, { ip: nextTestIp(), userAgent });

    expect(await requireStaff({ route: "/backoffice" })).toEqual({
      status: "signed_out",
    });
    expect(await refusals()).toEqual([]);
  });
});

// Seam 1: a route of Better Auth's that is off answers 404 over HTTP (A4.17),
// here the admin plugin's permission check.
describe("a visitor without a session who gets 404 (A5.5)", () => {
  test("leaves no row in the security log, of any event", async () => {
    const response = await auth.handler(
      new Request(`${testBaseUrl}/api/auth/admin/has-permission`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: testBaseUrl,
          "x-forwarded-for": nextTestIp(),
          "user-agent": userAgent,
        },
        body: JSON.stringify({ permissions: { user: ["create"] } }),
      }),
    );

    expect(response.status).toBe(404);
    expect(await owner`select event from app.security_events`).toEqual([]);
  });
});

describe("the staff gate for a staff account (A4.8)", () => {
  test.each([
    ["instructor", ["instructor"]],
    ["admin", ["admin"]],
    ["instructor,admin", ["instructor", "admin"]],
  ] as const)(
    "lets the role field %s into the backoffice, with its account and roles, and records nothing",
    async (roleField, roles) => {
      const staff = await signedInStaff(roleField);
      serveRequestWith(staff.cookie, { ip: nextTestIp(), userAgent });

      expect(await requireStaff({ route: "/backoffice" })).toMatchObject({
        status: "allowed",
        userId: staff.userId,
        roles,
      });
      expect(await refusals()).toEqual([]);
    },
  );

  // The account invites (a capability of the admin's) and creates a course
  // (one of the instructor's, by the matrix of A4.1).
  test("lets an account with both roles invite and create a course", async () => {
    const staff = await signedInStaff("instructor,admin");
    serveRequestWith(staff.cookie, { ip: nextTestIp(), userAgent });

    expect(
      await requireStaff({
        route: "/backoffice/equipe/convite",
        capability: "user:manage",
      }),
    ).toMatchObject({ status: "allowed", userId: staff.userId });
    expect(
      await requireStaff({ route: "/backoffice", capability: "course:create" }),
    ).toMatchObject({ status: "allowed", userId: staff.userId });
  });

  // The backoffice is visible to the instructor, so a capability the role lacks
  // is forbidden, not "not found" (section 4).
  test("answers forbidden to an instructor who asks to invite, and the security log gains a refusal with the 403", async () => {
    const instructor = await signedInStaff("instructor");
    const ip = nextTestIp();
    serveRequestWith(instructor.cookie, { ip, userAgent });

    expect(
      await requireStaff({
        route: "/backoffice/equipe/convite",
        capability: "user:manage",
      }),
    ).toEqual({ status: "forbidden" });
    expect(await refusals()).toEqual([
      {
        event: "access_denied",
        user_id: instructor.userId,
        ip,
        user_agent: userAgent,
        route: "/backoffice/equipe/convite",
        details: { status: 403 },
        count: 1,
      },
    ]);
  });

  test("still answers not found to an account with no staff role that asks for a capability", async () => {
    const holder = await signedInHolder();
    serveRequestWith(holder.cookie, { ip: nextTestIp(), userAgent });

    expect(
      await requireStaff({
        route: "/backoffice/equipe/convite",
        capability: "user:manage",
      }),
    ).toEqual({ status: "not_found" });
    expect(await refusals()).toMatchObject([
      { event: "access_denied", details: { status: 404 } },
    ]);
  });
});

describe("the staff gate's refusal, when its security log write fails", () => {
  // The application role loses the right to add rows to the security log
  // while each test runs, so the database refuses the write.
  beforeEach(async () => {
    await owner`revoke insert on app.security_events from dg_app`;
  });

  afterEach(async () => {
    await owner`grant insert on app.security_events to dg_app`;
  });

  // The failed query's error holds the values it sent, the full IP and the
  // user agent among them, and Next.js prints a thrown error whole.
  test("is still not found, and the failure is logged without the IP or the user agent (RNF-SEG-15)", async () => {
    const holder = await signedInHolder();
    const ip = nextTestIp();
    serveRequestWith(holder.cookie, { ip, userAgent });

    const { result, printed } = await printedDuring(() =>
      requireStaff({ route: "/backoffice" }),
    );

    expect(result).toEqual({ status: "not_found" });
    expect(logRecordsIn(printed)).toContainEqual(
      logged("staff-gate-refusal-record-failed", { error: /^\w+ \(42501\)$/ }),
    );
    expect(printed).not.toContain(ip);
    expect(printed).not.toContain("Navegador Fictício");
  });
});

// The sessions of this block begin at 2026-11-24T13:05:30Z, and a staff
// session's 12 hours end at 2026-11-25T01:05:30Z (A4.9).
describe("the staff gate for a staff session past its 12 hours (A4.10)", () => {
  // Only Date is faked: the database driver keeps its real timers.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T13:05:30.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // An action returns the answer as its result, and changes nothing: neither
  // the session nor the security log, as signing in again is no refusal.
  test.each([
    ["without", false],
    ["with", true],
  ])(
    "answers reauth, %s 'Lembrar de mim', whatever capability it asks for, and changes nothing",
    async (_, rememberMe) => {
      const staff = await signedInStaff("admin", { rememberMe });
      const [before] = await owner`
        select * from app.session where user_id = ${staff.userId}`;
      vi.setSystemTime(new Date("2026-11-25T01:05:31.000Z"));
      serveRequestWith(staff.cookie, { ip: nextTestIp(), userAgent });

      expect(
        await requireStaff({
          route: "/backoffice/equipe/convite",
          capability: "user:manage",
        }),
      ).toEqual({ status: "reauth" });
      expect(await requireStaff({ route: "/backoffice" })).toEqual({
        status: "reauth",
      });
      const [after] = await owner`
        select * from app.session where user_id = ${staff.userId}`;
      expect(after).toEqual(before);
      expect(await refusals()).toEqual([]);
    },
  );
});
