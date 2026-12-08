import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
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
import { inviteStaff } from "@/actions/auth/invite-staff";
import { auth, recordStaffInvite } from "@/data/auth";
import { testBaseUrl } from "@/test/base-url";
import { printedDuring } from "@/test/console";
import { logged, logRecordsIn } from "@/test/log";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { fakeMailer, linkOf, openLink } from "@/test/mailer";
import { serveRequestWith, signedInHolder } from "@/test/request";
import { signedInStaff } from "@/test/staff";

// Seam 2: the invite's Server Action, over the test database, as the
// application role. Of Next.js, only `headers()` is swapped, by the helper of
// seam 2, which hands the cookie of a real session and the client's IP and
// user agent. The admin of each test has just signed in, so the sign-in is
// recent, but where a test says otherwise (A4.4). This file reads the rows and
// cleans up as the migrations role, which owns the tables and may delete audit
// rows.
vi.mock("next/headers", () => import("@/test/request"));

const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events, app.audit_log cascade`;
});

beforeEach(async () => {
  await owner`truncate app.audit_log, app.security_events`;
});

afterAll(async () => {
  await owner.end();
});

const userAgent = "Mozilla/5.0 (Navegador Fictício)";

// A fictitious person to invite, with an e-mail of a domain reserved for
// documentation.
function invitedEmail() {
  return `convidada-${randomUUID()}@example.com`;
}

// The request the action serves from now on: that of an admin who has just
// signed in. The confirmation the admin's own sign-up sent is cleared.
async function servingAnAdmin() {
  const admin = await signedInStaff("admin");
  await fakeMailer.reset();
  serveRequestWith(admin.cookie, { ip: nextTestIp(), userAgent });
  return admin;
}

async function userWithEmail(email: string) {
  return owner<
    {
      id: string;
      name: string;
      email: string;
      role: string;
      email_verified: boolean;
      banned: boolean;
    }[]
  >`
    select id, name, email, role, email_verified, banned
    from app."user" where email = ${email}`;
}

// A new password long enough for a staff account (A4.19).
const staffNewPassword = "senha-nova-da-equipe-12";

// A POST to the Better Auth router, as the app's pages send it, from an IP of
// the request's own.
function post(path: string, body: Record<string, unknown>) {
  return auth.handler(
    new Request(`${testBaseUrl}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: testBaseUrl,
        "x-forwarded-for": nextTestIp(),
        "user-agent": userAgent,
      },
      body: JSON.stringify(body),
    }),
  );
}

function auditRows() {
  return owner`
    select actor_user_id, action, entity, entity_id, diff
    from app.audit_log order by created_at, id`;
}

describe("an invite by an admin with a recent sign-in (A4.2)", () => {
  test("creates the account with the invite's name and role, the holder's profile, a password login identity and one audit row, and records no consent", async () => {
    const admin = await servingAnAdmin();
    const email = invitedEmail();

    expect(
      await inviteStaff({ name: "Ana Fictícia", email, roles: ["instructor"] }),
    ).toEqual({ status: "invited" });

    const [invited] = await userWithEmail(email);
    expect(invited).toMatchObject({
      name: "Ana Fictícia",
      email,
      role: "instructor",
      email_verified: false,
      banned: false,
    });
    expect(
      await owner`
        select name, kind, is_primary from app.profiles
        where user_id = ${invited.id}`,
    ).toEqual([{ name: "Ana Fictícia", kind: "standard", is_primary: true }]);
    expect(
      await owner`
        select provider_id, account_id, password is not null as has_password
        from app.account where user_id = ${invited.id}`,
    ).toEqual([
      { provider_id: "credential", account_id: invited.id, has_password: true },
    ]);
    // Who, the action, the entity, before and after (RF-ADM-10). The row
    // keeps no name nor e-mail: it outlives the account, and personal data is
    // deleted for real (RN-15).
    expect(await auditRows()).toEqual([
      {
        actor_user_id: admin.userId,
        action: "staff_invited",
        entity: "user",
        entity_id: invited.id,
        diff: { before: null, after: { role: "instructor" } },
      },
    ]);
    // An acceptance recorded by the invite would be false: the person gives
    // it on the password screen (A4.15).
    expect(
      await owner`select document from app.consents where user_id = ${invited.id}`,
    ).toEqual([]);
  });

  // Both roles go in one field without a space, as the admin plugin splits it
  // at the commas without trimming (U4).
  test.each([
    [["instructor"], "instructor"],
    [["admin"], "admin"],
    [["instructor", "admin"], "instructor,admin"],
    [["admin", "instructor"], "instructor,admin"],
  ])("stores the roles %j as the role field %s", async (roles, roleField) => {
    await servingAnAdmin();
    const email = invitedEmail();

    await inviteStaff({ name: "Ana Fictícia", email, roles });

    expect(await userWithEmail(email)).toMatchObject([{ role: roleField }]);
  });

  // The link is a password reset's (A4.16), whose page is the app's
  // /redefinir-senha. The new password here has the 12 characters of a staff
  // account (A4.19), and comes with the acceptance, which the invite did not
  // record (A4.15).
  test("sends the invited person, and only them, the link that sets the password, with which they sign in", async () => {
    await servingAnAdmin();
    const email = invitedEmail();

    await inviteStaff({ name: "Ana Fictícia", email, roles: ["admin"] });

    await fakeMailer.settled();
    expect(fakeMailer.sent.map(({ to }) => to)).toEqual([email]);
    const opened = await openLink(linkOf(fakeMailer.sent[0]));
    const destination = new URL(opened.headers.get("location") ?? "");
    expect(destination.pathname).toBe("/redefinir-senha");
    const token = destination.searchParams.get("token") ?? "";
    expect(
      (
        await post("/reset-password", {
          token,
          newPassword: staffNewPassword,
          adultDeclaration: true,
          acceptance: true,
        })
      ).status,
    ).toBe(200);
    const signIn = await post("/sign-in/email", {
      email,
      password: staffNewPassword,
    });
    expect(signIn.status).toBe(200);
    expect(await signIn.json()).toMatchObject({
      user: { email, role: "admin" },
    });
  });

  // A sign-in reads the hash with Better Auth's own check: a hash it could not
  // read would fail the sign-in with a server error, not refuse the password.
  test("leaves a password nobody knows, made by Better Auth's hash: a sign-in before the person sets theirs is refused as a wrong password", async () => {
    await servingAnAdmin();
    const email = invitedEmail();

    await inviteStaff({ name: "Ana Fictícia", email, roles: ["instructor"] });

    const signIn = await post("/sign-in/email", {
      email,
      password: staffNewPassword,
    });
    expect(signIn.status).toBe(401);
    expect(await signIn.json()).toMatchObject({
      code: "INVALID_EMAIL_OR_PASSWORD",
    });
  });
});

// Every row of a user, table by table, to compare before and after.
async function userRows(userId: string) {
  return {
    user: await owner`select * from app."user" where id = ${userId}`,
    account: await owner`select * from app.account where user_id = ${userId}`,
    profiles: await owner`select * from app.profiles where user_id = ${userId}`,
  };
}

// Better Auth keeps an e-mail in lower case and looks it up so, so the same
// address in capitals is the same account.
describe("an invite of an e-mail that already has an account (A4.3)", () => {
  test.each([
    ["as the account has it", (email: string) => email],
    ["in capitals", (email: string) => email.toUpperCase()],
  ])(
    "written %s, is refused: no account changes, no audit row is written and no e-mail goes",
    async (_, written) => {
      const holder = await signedInHolder();
      const before = await userRows(holder.userId);
      await servingAnAdmin();

      expect(
        await inviteStaff({
          name: "Outra Pessoa",
          email: written(holder.email),
          roles: ["admin"],
        }),
      ).toEqual({ status: "email_taken" });

      expect(await userRows(holder.userId)).toEqual(before);
      expect(
        await owner`
          select id from app."user" where lower(email) = ${holder.email}`,
      ).toEqual([{ id: holder.userId }]);
      expect(await auditRows()).toEqual([]);
      await fakeMailer.settled();
      expect(fakeMailer.sent).toEqual([]);
    },
  );
});

// The refusals in the security log, oldest first. The sign-in of a staff
// account adds a row of its own, which is not the action's.
function refusals() {
  return owner`
    select event, user_id, ip, user_agent, route, details
    from app.security_events where event = 'access_denied'
    order by first_at, id`;
}

// Nothing of an invite was written or sent for this e-mail.
async function expectNothingInvited(email: string) {
  expect(await userWithEmail(email)).toEqual([]);
  expect(await auditRows()).toEqual([]);
  await fakeMailer.settled();
  expect(fakeMailer.sent).toEqual([]);
}

// RBAC.md's users besides the admin: another staff role, an account with no
// staff role and an anonymous request. Section 4 answers each: the backoffice
// is visible to the instructor, so the instructor is forbidden; it must not
// seem to exist to an account with no staff role; and a visitor signs in.
describe("an invite by someone who may not invite (A4.6)", () => {
  test("by an instructor is forbidden (403): nothing changes, and the security log gains the refusal", async () => {
    const instructor = await signedInStaff("instructor");
    await fakeMailer.reset();
    const ip = nextTestIp();
    serveRequestWith(instructor.cookie, { ip, userAgent });
    const email = invitedEmail();

    expect(
      await inviteStaff({ name: "Ana Fictícia", email, roles: ["admin"] }),
    ).toEqual({ status: "forbidden" });

    await expectNothingInvited(email);
    expect(await refusals()).toEqual([
      {
        event: "access_denied",
        user_id: instructor.userId,
        ip,
        user_agent: userAgent,
        route: "/backoffice/equipe/convite",
        details: { status: 403 },
      },
    ]);
  });

  test("by an account with no staff role is not found (404): nothing changes, and the security log gains the refusal", async () => {
    const holder = await signedInHolder();
    await fakeMailer.reset();
    serveRequestWith(holder.cookie, { ip: nextTestIp(), userAgent });
    const email = invitedEmail();

    expect(
      await inviteStaff({ name: "Ana Fictícia", email, roles: ["admin"] }),
    ).toEqual({ status: "not_found" });

    await expectNothingInvited(email);
    expect(await refusals()).toMatchObject([
      { user_id: holder.userId, details: { status: 404 } },
    ]);
  });

  test("without a session is signed out: nothing changes, and nothing is recorded", async () => {
    serveRequestWith(null, { ip: nextTestIp(), userAgent });
    const email = invitedEmail();

    expect(
      await inviteStaff({ name: "Ana Fictícia", email, roles: ["admin"] }),
    ).toEqual({ status: "signed_out" });

    await expectNothingInvited(email);
    expect(await refusals()).toEqual([]);
  });
});

// Inviting is a sensitive action: it asks for a sign-in of the last 10
// minutes, counted from the session's creation (A4.4). The admin of each test
// signs in at 2026-11-24T13:05:30Z, so the sign-in is recent until 13:15:30Z.
describe("an invite by an admin whose sign-in is more than 10 minutes old (A4.4)", () => {
  // Only Date is faked: the database driver keeps its real timers.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T13:05:30.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // Signing in again is no refusal, so the security log gains nothing.
  test("answers reauth a second past the 10 minutes: nothing is written or sent, and nothing is recorded", async () => {
    await servingAnAdmin();
    vi.setSystemTime(new Date("2026-11-24T13:15:31.000Z"));
    const email = invitedEmail();

    expect(
      await inviteStaff({ name: "Ana Fictícia", email, roles: ["instructor"] }),
    ).toEqual({ status: "reauth" });

    await expectNothingInvited(email);
    expect(await refusals()).toEqual([]);
  });

  test("still invites at the 10th minute", async () => {
    await servingAnAdmin();
    vi.setSystemTime(new Date("2026-11-24T13:15:30.000Z"));
    const email = invitedEmail();

    expect(
      await inviteStaff({ name: "Ana Fictícia", email, roles: ["instructor"] }),
    ).toEqual({ status: "invited" });
    expect(await userWithEmail(email)).toMatchObject([{ role: "instructor" }]);
  });
});

// An action is a public endpoint: whatever the screen sends, the action
// validates. The name follows the sign-up's rule (A2.3).
describe("an invite whose request is invalid", () => {
  test.each([
    ["a blank name", { name: "   " }],
    ["a name of more than 100 characters", { name: "a".repeat(101) }],
    ["an e-mail that is not one", { email: "convidada-sem-arroba" }],
    ["no role", { roles: [] }],
    ["a role that is not a staff one", { roles: ["user"] }],
  ])(
    "with %s is refused as invalid, and nothing is written or sent",
    async (_, change) => {
      await servingAnAdmin();
      const request = {
        name: "Ana Fictícia",
        email: invitedEmail(),
        roles: ["instructor"],
        ...change,
      };

      expect(await inviteStaff(request)).toEqual({ status: "invalid" });

      expect(
        await owner`select id from app."user" where email = ${request.email}`,
      ).toEqual([]);
      expect(await auditRows()).toEqual([]);
      await fakeMailer.settled();
      expect(fakeMailer.sent).toEqual([]);
    },
  );
});

// The invite write takes the invite the domain validated, whose role field is
// one that the staff roles make: one role, or both in the order the field
// lists them (U4). Any other field fails the typecheck, which checks this file.
describe("what the invite write writes", () => {
  test("has a role field of staff roles: another account's field, a blank one or a raw string is refused by the typecheck", () => {
    type Written = Parameters<typeof recordStaffInvite>[0];
    type Person = { name: string; email: string };

    expectTypeOf<Person & { roleField: "instructor" }>().toExtend<Written>();
    expectTypeOf<Person & { roleField: "admin" }>().toExtend<Written>();
    expectTypeOf<
      Person & { roleField: "instructor,admin" }
    >().toExtend<Written>();
    expectTypeOf<Person & { roleField: "user" }>().not.toExtend<Written>();
    expectTypeOf<Person & { roleField: "" }>().not.toExtend<Written>();
    expectTypeOf<
      Person & { roleField: "admin,instructor" }
    >().not.toExtend<Written>();
    expectTypeOf<Person & { roleField: string }>().not.toExtend<Written>();
  });
});

describe("an invite whose write fails in the database (A4.5)", () => {
  // The application role loses the right to add audit rows while each test
  // runs, so the database refuses the write's last statement, after the
  // account, its login identity and its profile.
  beforeEach(async () => {
    await owner`revoke insert on app.audit_log from dg_app`;
  });

  afterEach(async () => {
    await owner`grant insert on app.audit_log to dg_app`;
  });

  // The failed query's error holds the values it sent, the name, the e-mail
  // and the password's hash among them, and Next.js prints a thrown error
  // whole, with its causes (RNF-OBS-01).
  test("leaves no account and no audit row, sends nothing, and fails without the e-mail or the name, in the log or in the error", async () => {
    await servingAnAdmin();
    const email = invitedEmail();
    const accountsBefore = await owner`select id from app.account order by id`;

    const { result: failure, printed } = await printedDuring(() =>
      inviteStaff({ name: "Bia Fictícia", email, roles: ["admin"] }).then(
        () => null,
        (error: unknown) => error,
      ),
    );

    expect(failure).toBeInstanceOf(Error);
    expect(await userWithEmail(email)).toEqual([]);
    expect(await owner`select id from app.account order by id`).toEqual(
      accountsBefore,
    );
    expect(
      await owner`select id from app.profiles where name = 'Bia Fictícia'`,
    ).toEqual([]);
    expect(await auditRows()).toEqual([]);
    await fakeMailer.settled();
    expect(fakeMailer.sent).toEqual([]);
    expect(logRecordsIn(printed)).toContainEqual(
      logged("staff-invite-write-failed", { error: /^\w+ \(42501\)$/ }),
    );
    for (const text of [printed, inspect(failure)]) {
      expect(text).not.toContain(email);
      expect(text).not.toContain("Bia Fictícia");
    }
  });
});

// The send is a step apart, after the commit: a failure there leaves the
// invite done, as a failed send of an e-mail does (A3.9). The person still
// gets a link through "Esqueci minha senha" (A4.16).
describe("an invite whose link Better Auth fails to make", () => {
  // The application role loses the right to add the link's token while each
  // test runs.
  beforeEach(async () => {
    await owner`revoke insert on app.verification from dg_app`;
  });

  afterEach(async () => {
    await owner`grant insert on app.verification to dg_app`;
  });

  // The failed query's values hold the token of the link.
  test("is still done: the account and its audit row stay, nothing is sent, and the failure is logged without the e-mail", async () => {
    await servingAnAdmin();
    const email = invitedEmail();

    const { result, printed } = await printedDuring(() =>
      inviteStaff({ name: "Ana Fictícia", email, roles: ["instructor"] }),
    );

    expect(result).toEqual({ status: "invited" });
    const [invited] = await userWithEmail(email);
    expect(invited).toMatchObject({ role: "instructor" });
    expect(await auditRows()).toMatchObject([{ entity_id: invited.id }]);
    await fakeMailer.settled();
    expect(fakeMailer.sent).toEqual([]);
    expect(logRecordsIn(printed)).toContainEqual(
      logged("staff-invite-link-send-failed", { error: /^\w+ \(42501\)$/ }),
    );
    expect(printed).not.toContain(email);
  });
});
