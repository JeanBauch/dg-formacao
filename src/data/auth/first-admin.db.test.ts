import {
  afterAll,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  test,
  vi,
} from "vitest";
import { auth } from "@/data/auth";
import { bootstrapFirstAdmin } from "@/data/auth/staff-invite";
import { staffInvite } from "@/domain/auth";
import { testBaseUrl } from "@/test/base-url";
import { runBootstrap } from "@/test/bootstrap";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { fakeMailer, linkOf, resetTokenOf } from "@/test/mailer";
import { signedInHolder } from "@/test/request";
import { staffUser } from "@/test/staff";

// Each run spawns the command, which loads the invite's write.
vi.setConfig({ testTimeout: 60_000 });

// Seam 2, seen from outside: the bootstrap of the first admin runs as the Node
// command the technician runs, against the test database as the application
// role, and these tests read what it left there as the migrations role, which
// owns the tables and may delete audit rows. Every test starts from a
// database without accounts.
const owner = connect(testDatabase.migrationsUrl);

beforeEach(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events, app.audit_log cascade`;
});

afterAll(async () => {
  await owner.end();
});

// The first admin, a fictitious person with an e-mail of a domain reserved for
// documentation.
const firstAdmin = {
  name: "Admin Fictícia",
  email: "primeira-admin@example.com",
};

// The variables of production as the technician exports them, without the
// commit Vercel builds. The secrets are fictitious and made at run time.
function productionConfiguration() {
  const madeNow = Date.now().toString(36);
  return {
    APP_ENV: "production",
    DATABASE_URL: `${testDatabase.appUrl}?sslmode=verify-full`,
    DATABASE_CA_CERT:
      "-----BEGIN CERTIFICATE-----\nZmljdGljaW91cy1jYQ==\n-----END CERTIFICATE-----\n",
    MAILER_ADAPTER: "resend",
    RESEND_API_KEY: `re_${madeNow}`,
    MAILER_FROM: "DG Formação <nao-responda@dg-formacao.test>",
    BETTER_AUTH_URL: "https://dg-formacao.test",
    BETTER_AUTH_SECRET: madeNow.padEnd(32, madeNow),
    CRON_SECRET: `cron-${madeNow}`.padEnd(32, "c"),
    DAILY_JOB_HEARTBEAT_URL: `https://uptime.example.test/api/v1/heartbeat/${madeNow}`,
    VERCEL_GIT_COMMIT_SHA: "",
    OTEL_EXPORTER_OTLP_ENDPOINT: "",
    OTEL_EXPORTER_OTLP_LOGS_HEADERS: "",
    OTEL_EXPORTER_OTLP_TRACES_HEADERS: "",
  };
}

function bootstrap({ name, email } = firstAdmin) {
  return runBootstrap(["--email", email, "--name", name]);
}

// A password long enough for a staff account (A4.19).
const adminPassword = "senha-da-primeira-admin";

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
      },
      body: JSON.stringify(body),
    }),
  );
}

describe("the bootstrap of the first admin, on a database without an admin (A4.20)", () => {
  test("creates the account with the admin role, its password login identity, the holder's profile and an audit row whose actor is the account itself", async () => {
    const { exitCode } = await bootstrap();

    expect(exitCode).toBe(0);
    const [admin] = await owner<{ id: string }[]>`
      select id, name, email, role, email_verified from app."user"`;
    expect(admin).toEqual({
      id: admin.id,
      name: firstAdmin.name,
      email: firstAdmin.email,
      role: "admin",
      email_verified: false,
    });
    expect(
      await owner`
        select provider_id, account_id, password is not null as has_password
        from app.account where user_id = ${admin.id}`,
    ).toEqual([
      { provider_id: "credential", account_id: admin.id, has_password: true },
    ]);
    expect(
      await owner`
        select name, kind, is_primary from app.profiles
        where user_id = ${admin.id}`,
    ).toEqual([{ name: firstAdmin.name, kind: "standard", is_primary: true }]);
    expect(
      await owner`
        select actor_user_id, action, entity, entity_id, diff
        from app.audit_log`,
    ).toEqual([
      {
        actor_user_id: admin.id,
        action: "admin_bootstrapped",
        entity: "user",
        entity_id: admin.id,
        diff: { before: null, after: { role: "admin" } },
      },
    ]);
    expect(await owner`select document from app.consents`).toEqual([]);
  });

  // Without the send, no link exists: the person asks for one through
  // "Esqueci minha senha".
  test("makes no link to set the password, and prints no e-mail", async () => {
    const { printed } = await bootstrap();

    expect(await owner`select identifier from app.verification`).toEqual([]);
    expect(printed).not.toContain(firstAdmin.email);
  });

  // Seam 1 from here: the person goes the path of A4.16 over Better Auth's
  // HTTP handler, with the acceptance (A4.15) and a password of 12 characters
  // or more (A4.19).
  test("leaves an admin who sets the password through 'Esqueci minha senha' and signs in as staff", async () => {
    await bootstrap();

    await post("/request-password-reset", {
      email: firstAdmin.email,
      redirectTo: "/redefinir-senha",
    });
    await fakeMailer.settled();
    const [message] = fakeMailer.sent;
    const token = await resetTokenOf(linkOf(message));
    expect(
      (
        await post("/reset-password", {
          token,
          newPassword: adminPassword,
          adultDeclaration: true,
          acceptance: true,
        })
      ).status,
    ).toBe(200);
    const signIn = await post("/sign-in/email", {
      email: firstAdmin.email,
      password: adminPassword,
    });

    expect(signIn.status).toBe(200);
    expect(await signIn.json()).toMatchObject({
      user: { email: firstAdmin.email, role: "admin", emailVerified: true },
    });
    expect(
      await owner`
        select event from app.security_events
        where event = 'staff_sign_in_succeeded'`,
    ).toEqual([{ event: "staff_sign_in_succeeded" }]);
  });

  test("still runs on a database whose staff has no admin, only an instructor", async () => {
    await staffUser("instructor");

    const { exitCode } = await bootstrap();

    expect(exitCode).toBe(0);
    expect(
      await owner`select role from app."user" where email = ${firstAdmin.email}`,
    ).toEqual([{ role: "admin" }]);
  });
});

// The bootstrap writes only the admin's invite as the domain validates it,
// whose e-mail is in lower case (A4.21): the person as the arguments name
// them, or the invite of another role, fails the typecheck, which checks this
// file.
describe("what the bootstrap writes", () => {
  test("is the admin's invite alone: the bare person or another role's invite is refused by the typecheck", () => {
    type Written = Parameters<typeof bootstrapFirstAdmin>[0];
    type Person = { name: string; email: string };

    expectTypeOf<Person & { roleField: "admin" }>().toExtend<Written>();
    expectTypeOf<Person>().not.toExtend<Written>();
    expectTypeOf<
      Person & { roleField: "instructor" }
    >().not.toExtend<Written>();
    expectTypeOf<
      Person & { roleField: "instructor,admin" }
    >().not.toExtend<Written>();
  });
});

// The first admin's invite, validated as the command validates its arguments.
function firstAdminInvite(person: { name: string; email: string }) {
  const invite = staffInvite({ ...person, roles: ["admin"] });
  if (invite?.roleField !== "admin") {
    throw new Error("The fictitious person makes no admin's invite");
  }
  return invite;
}

// Two technicians who run the bootstrap at the same time, each with an e-mail
// of their own, so the unique e-mail keeps nothing apart. The calls run here,
// in one process whose database client keeps several connections, so both
// transactions are open at once, as two runs of the command would be.
describe("two bootstraps at once, on a database without an admin (A4.21)", () => {
  test("leave one admin with one audit row, and the other is refused, writing nothing", async () => {
    const results = await Promise.all([
      bootstrapFirstAdmin(firstAdminInvite(firstAdmin)),
      bootstrapFirstAdmin(
        firstAdminInvite({
          name: "Outra Admin",
          email: "outra-admin@example.com",
        }),
      ),
    ]);

    expect(results.map(({ status }) => status).sort()).toEqual([
      "admin_exists",
      "bootstrapped",
    ]);
    expect(await owner`select role from app."user"`).toEqual([
      { role: "admin" },
    ]);
    expect(await owner`select action from app.audit_log`).toEqual([
      { action: "admin_bootstrapped" },
    ]);
  });
});

// Every row the bootstrap could write, table by table.
async function everyRow() {
  return {
    users: await owner`select * from app."user" order by id`,
    accounts: await owner`select * from app.account order by id`,
    profiles: await owner`select * from app.profiles order by id`,
    consents: await owner`select * from app.consents order by id`,
    audit: await owner`select * from app.audit_log order by id`,
    verifications: await owner`select * from app.verification order by id`,
  };
}

describe("the bootstrap refused (A4.21)", () => {
  test("on a database that already has an admin, writes nothing and fails", async () => {
    await bootstrap();
    const before = await everyRow();

    const { exitCode, printed } = await bootstrap({
      name: "Outra Admin",
      email: "outra-admin@example.com",
    });

    expect(exitCode).toBe(1);
    expect(printed).toContain("an admin already exists");
    expect(await everyRow()).toEqual(before);
  });

  // The role field keeps both roles, comma-separated, in either order (A4.8).
  test.each(["instructor,admin", "admin,instructor"] as const)(
    "on a database whose admin has the role field %s, writes nothing and fails",
    async (roleField) => {
      await staffUser(roleField);
      const before = await everyRow();

      const { exitCode } = await bootstrap();

      expect(exitCode).toBe(1);
      expect(await everyRow()).toEqual(before);
    },
  );

  // Better Auth keeps an e-mail in lower case, so the same address in
  // capitals is the same account.
  test.each([
    ["as the account has it", (email: string) => email],
    ["in capitals", (email: string) => email.toUpperCase()],
  ])(
    "with an e-mail that already has an account, written %s, writes nothing and fails",
    async (_, written) => {
      const holder = await signedInHolder();
      const before = await everyRow();

      const { exitCode, printed } = await bootstrap({
        name: firstAdmin.name,
        email: written(holder.email),
      });

      expect(exitCode).toBe(1);
      expect(printed).toContain("the e-mail already has an account");
      expect(printed).not.toContain(holder.email);
      expect(await everyRow()).toEqual(before);
    },
  );

  // The technician exports the variables of production, where the Resend
  // adapter needs its sender too.
  test("with a configuration the app refuses, names the variable, writes nothing and fails", async () => {
    const { exitCode, printed } = await runBootstrap(
      ["--email", firstAdmin.email, "--name", firstAdmin.name],
      {
        MAILER_ADAPTER: "resend",
        RESEND_API_KEY: "chave-ficticia-do-resend",
        MAILER_FROM: "",
      },
    );

    expect(exitCode).toBe(1);
    expect(printed).toContain("MAILER_FROM");
    expect(printed).not.toContain("chave-ficticia-do-resend");
    expect(printed).not.toContain(firstAdmin.email);
    expect(await everyRow()).toMatchObject({ users: [], audit: [] });
  });

  // The technician's machine has the variables of production, which Vercel
  // gives the commit it built, but no such commit: the command names the
  // release by its own checkout's. It gets past the configuration up to the
  // arguments, which are missing here, so it connects to nothing.
  test("with the configuration of production and no commit SHA, the configuration is accepted", async () => {
    const { exitCode, printed } = await runBootstrap(
      ["--name", "Admin"],
      productionConfiguration(),
    );

    expect(exitCode).toBe(1);
    expect(printed).not.toContain("VERCEL_GIT_COMMIT_SHA");
    expect(printed).toContain("Bootstrap refused");
  });

  // git gives no commit when it is missing, when the folder is no checkout or
  // when it refuses the checkout; a GIT_DIR that names no repository makes it
  // fail the same way.
  const noCommit = { GIT_DIR: "no-such-repository" };

  test("where git gives no commit, in ci, the command runs as usual", async () => {
    const { exitCode, printed } = await runBootstrap(
      ["--name", "Admin"],
      noCommit,
    );

    expect(exitCode).toBe(1);
    expect(printed).toContain("Bootstrap refused");
    expect(printed).not.toContain("rev-parse");
  });

  test("where git gives no commit, with the configuration of production and no commit SHA, the configuration names the variable", async () => {
    const { exitCode, printed } = await runBootstrap(["--name", "Admin"], {
      ...productionConfiguration(),
      ...noCommit,
    });

    expect(exitCode).toBe(1);
    expect(printed).toContain(
      "VERCEL_GIT_COMMIT_SHA: is required when APP_ENV is staging or production",
    );
    expect(printed).not.toContain("rev-parse");
  });

  test.each([
    ["no e-mail", ["--name", firstAdmin.name]],
    ["an e-mail that is not one", ["--email", "admin", "--name", "Admin"]],
    ["no name", ["--email", firstAdmin.email]],
    ["a blank name", ["--email", firstAdmin.email, "--name", "  "]],
    ["an option it does not know", ["--email", firstAdmin.email, "--x"]],
  ])("with %s, writes nothing and fails", async (_, args) => {
    const { exitCode, printed } = await runBootstrap(args);

    expect(exitCode).toBe(1);
    expect(printed).toContain("Bootstrap refused");
    expect(printed).not.toContain(firstAdmin.email);
    expect(await everyRow()).toMatchObject({ users: [], audit: [] });
  });
});
