import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { auth, recordStaffInvite } from "@/data/auth";
import { bootstrapFirstAdmin } from "@/data/auth/staff-invite";
import { staffInvite } from "@/domain/auth";
import { testBaseUrl } from "@/test/base-url";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { signUp } from "@/test/sign-up";
import { staffUser } from "@/test/staff";
import {
  seedAdmin,
  seedHolder,
  seedInstructor,
  seedInstructorAdmin,
  seedStaff,
} from "@/test/seed-accounts";

const seedScript = resolve(import.meta.dirname, "../../../scripts/db-seed.mts");

// Each run spawns the script, which loads the whole authentication.
vi.setConfig({ testTimeout: 60_000 });

// A1.8, seen from outside: the seed runs as a Node script, as `pnpm db:seed`
// does, against the test database as the application role, and these tests
// read what it left there as the migrations role, which owns the tables. The
// accounts' sign-ins go through the Better Auth HTTP handler (seam 1).
const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events, app.audit_log cascade`;
});

beforeEach(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events, app.audit_log cascade`;
});

afterAll(async () => {
  await owner.end();
});

// The environment of a local or CI run of the seed, as .env.example has it,
// pointed at the test database, which it reaches without the project's CA,
// whatever the developer's shell exports.
const seedEnvironment = {
  APP_ENV: "ci",
  SIGNUP_ENABLED: "true",
  DATABASE_URL: testDatabase.appUrl,
  DATABASE_CA_CERT: "",
  MAILER_ADAPTER: "file",
  VERCEL: "",
  BETTER_AUTH_URL: "",
};

// What Vitest adds to the environment of the tests: NODE_ENV=test puts Better
// Auth in test mode, which skips the origin check and the secret's validation,
// and `pnpm db:seed` runs with none of them.
function setByVitest(name: string) {
  return name === "NODE_ENV" || name === "TEST" || name.startsWith("VITEST");
}

// Runs the seed script and resolves with what it printed; rejects, with the
// script's own output, when it exits with an error.
async function runSeed(environment: Record<string, string> = {}) {
  // Next.js types NODE_ENV as always set; this child, as `pnpm db:seed`, has
  // none.
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !setByVitest(name)),
  ) as NodeJS.ProcessEnv;
  try {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      [seedScript],
      { env: { ...inherited, ...seedEnvironment, ...environment } },
    );
    return `${stdout}${stderr}`;
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    throw new Error(`The seed failed:\n${stdout ?? ""}${stderr ?? ""}`, {
      cause: error,
    });
  }
}

// A sign-in through the real route, from an IP of the test's own.
function signIn({ email, password }: { email: string; password: string }) {
  return auth.handler(
    new Request(`${testBaseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: testBaseUrl,
        "x-forwarded-for": nextTestIp(),
      },
      body: JSON.stringify({ email, password }),
    }),
  );
}

// Every row of the accounts', counted table by table.
async function storedRows() {
  const [counts] = await owner<
    {
      users: number;
      accounts: number;
      holderProfiles: number;
      profiles: number;
      consents: number;
      auditEntries: number;
    }[]
  >`
    select
      (select count(*)::int from app."user") as users,
      (select count(*)::int from app.account) as accounts,
      (select count(*)::int from app.profiles where is_primary)
        as "holderProfiles",
      (select count(*)::int from app.profiles) as profiles,
      (select count(*)::int from app.consents) as consents,
      (select count(*)::int from app.audit_log) as "auditEntries"`;
  return counts;
}

function holderRow() {
  return owner<{ email_verified: boolean }[]>`
    select email_verified from app."user" where email = ${seedHolder.email}`;
}

describe("the seed (A1.8)", () => {
  test("creates a holder with the e-mail confirmed, their profile and their consents", async () => {
    await runSeed();

    expect(await holderRow()).toEqual([{ email_verified: true }]);
    expect(
      await owner`
        select p.name, p.kind, p.is_primary from app.profiles p
        join app."user" u on u.id = p.user_id
        where u.email = ${seedHolder.email}`,
    ).toEqual([{ name: seedHolder.name, kind: "standard", is_primary: true }]);
    expect(
      await owner`
        select c.document from app.consents c
        join app."user" u on u.id = c.user_id
        where u.email = ${seedHolder.email}
        order by c.document::text`,
    ).toEqual([
      { document: "adult_declaration" },
      { document: "privacy_policy" },
      { document: "terms_of_use" },
    ]);
  });

  test("leaves a holder who signs in with the seed's password, through the real route", async () => {
    await runSeed();

    const response = await signIn(seedHolder);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      user: { email: seedHolder.email, emailVerified: true },
    });
  });

  test("gives every account an e-mail of a domain reserved for tests", async () => {
    await runSeed();

    // RFC 2606, kept by RFC 6761: example.com, example.net and example.org,
    // and the names under .test, .example, .invalid and .localhost.
    const reserved =
      /@(example\.(com|net|org)|([a-z0-9-]+\.)+(test|example|invalid|localhost))$/;
    const emails = (
      await owner<{ email: string }[]>`select email from app."user"`
    ).map(({ email }) => email);
    expect(emails).toHaveLength(4);
    for (const email of emails) expect(email).toMatch(reserved);
  });

  test("run twice, duplicates nothing", async () => {
    await runSeed();
    const afterTheFirst = await storedRows();

    await runSeed();

    // The four accounts, each with one login identity, one profile and the
    // three consents, and one audit entry for each of the staff's invites.
    expect(afterTheFirst).toEqual({
      users: 4,
      accounts: 4,
      holderProfiles: 4,
      profiles: 4,
      consents: 12,
      auditEntries: 3,
    });
    expect(await storedRows()).toEqual(afterTheFirst);
    expect(await holderRow()).toEqual([{ email_verified: true }]);
  });

  test("finishes the holder an earlier run left with the e-mail unconfirmed", async () => {
    // The sign-up of a run that stopped before opening the link.
    const signedUp = await auth.handler(
      new Request(`${testBaseUrl}/api/auth/sign-up/email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: testBaseUrl,
          "x-forwarded-for": nextTestIp(),
        },
        body: JSON.stringify({
          name: seedHolder.name,
          email: seedHolder.email,
          password: seedHolder.password,
          adultDeclaration: true,
          acceptance: true,
        }),
      }),
    );
    expect(signedUp.status).toBe(200);
    expect(await holderRow()).toEqual([{ email_verified: false }]);

    await runSeed();

    expect(await holderRow()).toEqual([{ email_verified: true }]);
    expect(
      await owner`
        select id from app."user" where email = ${seedHolder.email}`,
    ).toHaveLength(1);
  });

  test("counts each account's requests under that account's own IP, for the rate limit", async () => {
    await runSeed();

    // A key is the IP and the route: `${ip}|${route}`.
    const ips = (
      await owner<{ key: string }[]>`select key from app.rate_limit`
    ).map(({ key }) => key.slice(0, key.indexOf("|")));
    expect(new Set(ips)).toEqual(
      new Set([seedHolder, ...seedStaff].map(({ ip }) => ip)),
    );
    // The security log names the account of each staff's reset, and keeps the
    // IP its requests came from: the account's own, in every row.
    for (const staff of seedStaff) {
      expect(
        await owner`
          select distinct host(s.ip) as ip from app.security_events s
          join app."user" u on u.id = s.user_id
          where u.email = ${staff.email}`,
      ).toEqual([{ ip: staff.ip }]);
    }
  });

  test("gives each account a simulated IP of its own, which no test is ever given", () => {
    const ips = [seedHolder, ...seedStaff].map(({ ip }) => ip);

    expect(new Set(ips).size).toBe(4);
    // At least one full cycle of the tests' IP helper over its three ranges,
    // whatever its cap per range: a /24 holds 256 addresses.
    const issued = Array.from({ length: 3 * 256 }, () => nextTestIp());
    for (const ip of ips) {
      // RFC 5737: 192.0.2.0/24, 198.51.100.0/24 and 203.0.113.0/24.
      expect(ip).toMatch(/^(192\.0\.2|198\.51\.100|203\.0\.113)\.\d+$/);
      expect(issued).not.toContain(ip);
    }
  });

  test("prints no e-mail, password or link", async () => {
    const printed = await runSeed();

    for (const { email, password } of [seedHolder, ...seedStaff]) {
      expect(printed).not.toContain(email);
      expect(printed).not.toContain(password);
    }
    expect(printed).not.toContain("token=");
  });

  // B7.8: the seed's variables are the app's, validated when it starts.
  test("with a configuration the app refuses, names the variable, prints no value and writes nothing", async () => {
    const failure = await runSeed({
      MAILER_ADAPTER: "resend",
      RESEND_API_KEY: "chave-ficticia-do-resend",
      MAILER_FROM: "",
    }).then(
      () => {
        throw new Error("expected the seed to fail");
      },
      (error: Error) => error.message,
    );

    expect(failure).toContain("MAILER_FROM");
    expect(failure).not.toContain("chave-ficticia-do-resend");
    expect((await storedRows()).users).toBe(0);
  });

  test("refuses to run against a hosted environment, and writes nothing", async () => {
    await expect(
      runSeed({
        APP_ENV: "production",
        DATABASE_URL: `${testDatabase.appUrl}?sslmode=verify-full`,
        DATABASE_CA_CERT:
          "-----BEGIN CERTIFICATE-----\nZmljdGljaW91cy1jYQ==\n-----END CERTIFICATE-----\n",
        MAILER_ADAPTER: "resend",
        RESEND_API_KEY: "fake-resend-api-key",
        MAILER_FROM: "nao-responda@dg-formacao.test",
        BETTER_AUTH_URL: "https://dg-formacao.test",
        BETTER_AUTH_SECRET: "fake-better-auth-secret-of-32-characters",
        CRON_SECRET: "c".repeat(32),
        DAILY_JOB_HEARTBEAT_URL:
          "https://uptime.example.test/api/v1/heartbeat/tokenficticio",
        VERCEL_GIT_COMMIT_SHA: "fedcba9876543210fedcba9876543210fedcba98",
      }),
    ).rejects.toThrow("The seed runs only with APP_ENV local or ci");

    expect((await storedRows()).users).toBe(0);
  });

  // The one refused address here that does reach the test database, so a
  // refusal that came late would leave rows: this machine under a name the
  // guard does not take.
  test("refuses this machine under another name before it writes any account, the holder's or the staff's", async () => {
    const run = runSeed({
      DATABASE_URL: testDatabase.appUrl.replace("@localhost:", "@LOCALHOST:"),
    });

    await expect(run).rejects.toThrow(
      "The seed runs only against a database on this machine",
    );
    expect(await storedRows()).toEqual({
      users: 0,
      accounts: 0,
      holderProfiles: 0,
      profiles: 0,
      consents: 0,
      auditEntries: 0,
    });
  });

  test("refuses, with APP_ENV ci too, a database off this machine, without naming it, and writes nothing", async () => {
    const run = runSeed({
      DATABASE_URL:
        "postgresql://dg_app:hosted-password@db.example.invalid:5432/dg_formacao_test",
    });

    await expect(run).rejects.toThrow(
      "The seed runs only against a database on this machine",
    );
    await expect(run).rejects.not.toThrow(
      /db\.example\.invalid|hosted-password|postgresql:/,
    );
    expect(await storedRows()).toEqual({
      users: 0,
      accounts: 0,
      holderProfiles: 0,
      profiles: 0,
      consents: 0,
      auditEntries: 0,
    });
  });
});

// The id of the account with this e-mail.
async function idOf(email: string) {
  const [found] = await owner<{ id: string }[]>`
    select id from app."user" where email = ${email}`;
  return found.id;
}

// The invite of one of the seed's staff, as the domain validates it.
function inviteOf(staff: (typeof seedStaff)[number]) {
  const invite = staffInvite(staff);
  if (invite === null) throw new Error("The seed's invite is invalid");
  return invite;
}

describe("the seed of the staff (A1.8)", () => {
  test("run twice, leaves the finished staff as they were: no other reset is asked, and no password is set again", async () => {
    async function leftByTheSeed() {
      return {
        passwords: await owner`
          select user_id, password from app.account order by user_id`,
        events: await owner`
          select event, user_id, count from app.security_events
          order by event, user_id`,
      };
    }
    await runSeed();
    const afterTheFirst = await leftByTheSeed();

    await runSeed();

    expect(afterTheFirst.passwords).toHaveLength(4);
    expect(await leftByTheSeed()).toEqual(afterTheFirst);
  });

  test("on a database that already has an admin of its own, creates the staff too: that admin invites the seed's, which invites the others", async () => {
    const own = await staffUser("admin");

    await runSeed();

    for (const staff of seedStaff) {
      expect((await signIn(staff)).status).toBe(200);
    }
    expect(
      await owner`
        select actor_user_id, action, entity_id from app.audit_log
        order by diff->'after'->>'role'`,
    ).toEqual(
      [
        [own.userId, await idOf(seedAdmin.email)],
        [await idOf(seedAdmin.email), await idOf(seedInstructor.email)],
        [await idOf(seedAdmin.email), await idOf(seedInstructorAdmin.email)],
      ].map(([actor, invited]) => ({
        actor_user_id: actor,
        action: "staff_invited",
        entity_id: invited,
      })),
    );
  });

  test("on a database whose own staff has no admin, makes the seed's admin the first admin: no one without the admin role invites", async () => {
    await staffUser("instructor");

    await runSeed();

    const adminId = await idOf(seedAdmin.email);
    expect(
      await owner`
        select actor_user_id, action from app.audit_log
        order by diff->'after'->>'role'`,
    ).toEqual([
      { actor_user_id: adminId, action: "admin_bootstrapped" },
      { actor_user_id: adminId, action: "staff_invited" },
      { actor_user_id: adminId, action: "staff_invited" },
    ]);
  });

  test("finishes the staff an earlier run left invited and not finished, and invites only the one still missing", async () => {
    // The writes of a run that stopped before finishing any invite.
    const admin = inviteOf(seedAdmin);
    if (admin.roleField !== "admin") throw new Error("Not the admin's invite");
    await bootstrapFirstAdmin(admin);
    await recordStaffInvite(
      inviteOf(seedInstructor),
      await idOf(seedAdmin.email),
    );

    await runSeed();

    for (const staff of seedStaff) {
      expect((await signIn(staff)).status).toBe(200);
    }
    expect(await storedRows()).toMatchObject({
      users: 4,
      consents: 12,
      auditEntries: 3,
    });
  });

  test("creates each staff account through the invite write alone: one audit entry for each, the first admin's and then that admin's invites, and no link sent but the one each account asks for", async () => {
    await runSeed();

    const adminId = await idOf(seedAdmin.email);
    const instructorId = await idOf(seedInstructor.email);
    const bothId = await idOf(seedInstructorAdmin.email);
    expect(
      await owner`
        select actor_user_id, action, entity_id, diff from app.audit_log
        order by diff->'after'->>'role'`,
    ).toEqual([
      {
        actor_user_id: adminId,
        action: "admin_bootstrapped",
        entity_id: adminId,
        diff: { before: null, after: { role: "admin" } },
      },
      {
        actor_user_id: adminId,
        action: "staff_invited",
        entity_id: instructorId,
        diff: { before: null, after: { role: "instructor" } },
      },
      {
        actor_user_id: adminId,
        action: "staff_invited",
        entity_id: bothId,
        diff: { before: null, after: { role: "instructor,admin" } },
      },
    ]);
    // The invite's send would ask Better Auth for a link of its own, which the
    // security log would count as one more request, with no IP.
    expect(
      await owner`
        select user_id, host(ip) as ip, count from app.security_events
        where event = 'password_reset_requested'
        order by ip`,
    ).toEqual(
      [
        { user_id: instructorId, ip: seedInstructor.ip },
        { user_id: adminId, ip: seedAdmin.ip },
        { user_id: bothId, ip: seedInstructorAdmin.ip },
      ].map((row) => ({ ...row, count: 1 })),
    );
  });

  test("finishes each invite with the acceptance and a password that signs in through the real route, with the account's roles", async () => {
    await runSeed();

    for (const { staff, role } of [
      { staff: seedAdmin, role: "admin" },
      { staff: seedInstructor, role: "instructor" },
      { staff: seedInstructorAdmin, role: "instructor,admin" },
    ]) {
      const response = await signIn(staff);

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        user: { email: staff.email, role, emailVerified: true },
      });
      expect(
        await owner`
          select c.document from app.consents c
          join app."user" u on u.id = c.user_id
          where u.email = ${staff.email}
          order by c.document::text`,
      ).toEqual([
        { document: "adult_declaration" },
        { document: "privacy_policy" },
        { document: "terms_of_use" },
      ]);
    }
  });

  // A person who signed up by hand, on the local database, with an e-mail of
  // the seed's staff: their user has no staff role, or another one. The seed
  // fails, and changes nothing of that user, before it asks a reset for them,
  // sets a password or confirms the e-mail; nor does that user invite anyone.
  test.each([
    {
      confirmed: true,
      role: "user",
      whose: "instructor's",
      staff: seedInstructor,
    },
    {
      confirmed: false,
      role: "user",
      whose: "instructor's",
      staff: seedInstructor,
    },
    { confirmed: true, role: "user", whose: "admin's", staff: seedAdmin },
    { confirmed: true, role: "instructor", whose: "admin's", staff: seedAdmin },
  ])(
    "fails when a user (e-mail confirmed: $confirmed, role $role) holds the seed $whose e-mail, and changes nothing of that user",
    async ({ confirmed, role, staff }) => {
      const ownPassword = "senha-de-quem-se-cadastrou-1";
      const { userId } = await signUp(staff.email, ownPassword);
      await owner`
        update app."user" set email_verified = ${confirmed}, role = ${role}
        where id = ${userId}`;
      const userRow = () => owner`
        select u.role, u.email_verified, a.password from app."user" u
        join app.account a on a.user_id = u.id
        where u.id = ${userId}`;
      const before = await userRow();

      const printed = await runSeed().catch((error: Error) => error.message);

      expect(printed).toContain(
        "Seed failed: A staff e-mail of the seed already belongs to a user without the roles the seed gives it.",
      );
      for (const { email, password } of [seedHolder, ...seedStaff]) {
        expect(printed).not.toContain(email);
        expect(printed).not.toContain(password);
      }
      expect(printed).not.toContain(ownPassword);
      expect(printed).not.toContain("token=");
      expect(await userRow()).toEqual(before);
      expect(
        await owner`
          select event from app.security_events
          where user_id = ${userId} and event = 'password_reset_requested'`,
      ).toEqual([]);
      expect(
        await owner`
          select action from app.audit_log where actor_user_id = ${userId}`,
      ).toEqual([]);
    },
  );

  test("creates an instructor, an admin and an account with both roles, each with the holder's profile", async () => {
    await runSeed();

    expect(
      await owner`
        select u.email, u.name, u.role, p.name as profile, p.kind, p.is_primary
        from app."user" u join app.profiles p on p.user_id = u.id
        where u.role <> 'user'
        order by u.role`,
    ).toEqual(
      [
        { staff: seedAdmin, role: "admin" },
        { staff: seedInstructor, role: "instructor" },
        { staff: seedInstructorAdmin, role: "instructor,admin" },
      ].map(({ staff, role }) => ({
        email: staff.email,
        name: staff.name,
        role,
        profile: staff.name,
        kind: "standard",
        is_primary: true,
      })),
    );
  });
});
