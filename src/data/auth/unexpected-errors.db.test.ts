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
import { inviteStaff } from "@/actions/auth/invite-staff";
import { auth, requireStaff } from "@/data/auth";
import { createFakeSentryTransport } from "@/infra/telemetry/fake";
import { startErrorReporting } from "@/infra/telemetry/sentry";
import { testBaseUrl } from "@/test/base-url";
import { printedDuring } from "@/test/console";
import { connect, testDatabase } from "@/test/db/test-database";
import { closedGate, removeGate } from "@/test/db/write-gate";
import { nextTestIp } from "@/test/ip";
import { fakeMailer, linkOf, resetTokenOf } from "@/test/mailer";
import {
  holderPassword,
  serveRequestWith,
  signedInHolder,
} from "@/test/request";
import { signedInStaff } from "@/test/staff";

// The configuration is read when the code under test loads, so the DSN, a
// fictitious one whose address the fake transport takes the place of, is set
// before the imports run, and restored after the file.
vi.hoisted(() => {
  vi.stubEnv("SENTRY_DSN", "http://chaveficticia@localhost:9/1");
});

// Seam 1 (B4.5): the Better Auth HTTP handler and the staff gate, in the
// process, over the test database, with the application's own telemetry and
// its error reporting, the real SDK with a fake transport in place of the
// provider's. Of Next.js, only `headers()` is swapped, for the staff gate.
vi.mock("next/headers", () => import("@/test/request"));

// The code under test connects as the application role; this file sets roles
// and cleans up as the migrations role, which owns the tables.
const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events cascade`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await owner.end();
});

// Each test starts the error reporting anew, and reads what it sent once it
// has stopped it, which sends what was waiting.
let fake: ReturnType<typeof createFakeSentryTransport>;
let reporting: ReturnType<typeof startErrorReporting>;

beforeEach(() => {
  fake = createFakeSentryTransport();
  reporting = startErrorReporting(fake.transport);
});

afterEach(() => reporting.shutdown());

async function sentEvents() {
  await reporting.shutdown();
  return fake.events;
}

function post(
  path: string,
  body: Record<string, unknown>,
  { ip = nextTestIp(), headers = {} }: { ip?: string; headers?: object } = {},
) {
  return auth.handler(
    new Request(`${testBaseUrl}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: testBaseUrl,
        "x-forwarded-for": ip,
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}

let signUps = 0;

// The form of a valid sign-up by a fictitious holder, with an e-mail of a
// domain reserved for documentation.
function holder() {
  signUps += 1;
  return {
    name: "Maria Fictícia",
    email: `titular-inesperado-${signUps}@example.com`,
    password: "senha-de-teste-1",
    adultDeclaration: true,
    acceptance: true,
  };
}

// A sign-in attempt with an e-mail that has no account, which Better Auth
// refuses with 401 when the rate limit lets it through.
function signInAttempt(ip = nextTestIp()) {
  return post(
    "/sign-in/email",
    { email: "ninguem-cadastrado@example.com", password: "senha-tentada-1" },
    { ip },
  );
}

// The flows of seam 1 of spec A that end in 4xx: an expected result, which is
// no error of the app's (B4.5).
describe("an expected result sends no event to Sentry (B4.5)", () => {
  test("a sign-up the validation refuses", async () => {
    const response = await post("/sign-up/email", {
      ...holder(),
      adultDeclaration: false,
    });

    expect(response.status).toBe(400);
    expect(await sentEvents()).toEqual([]);
  });

  test("a sign-in the rate limit refuses", async () => {
    const ip = nextTestIp();
    const statuses: number[] = [];

    for (let attempt = 1; attempt <= 6; attempt += 1) {
      statuses.push((await signInAttempt(ip)).status);
    }

    expect(statuses.at(-1)).toBe(429);
    expect(await sentEvents()).toEqual([]);
  });

  test("a failed sign-in", async () => {
    const response = await signInAttempt();

    expect(response.status).toBe(401);
    expect(await sentEvents()).toEqual([]);
  });

  test("a request a page of another site sent, refused with 403", async () => {
    const response = await post("/sign-in/email", holder(), {
      headers: { "sec-fetch-site": "cross-site" },
    });

    expect(response.status).toBe(403);
    expect(await sentEvents()).toEqual([]);
  });

  test("a route the R0 does not use, refused with 404", async () => {
    const response = await post("/update-user", { name: "Outro Nome" });

    expect(response.status).toBe(404);
    expect(await sentEvents()).toEqual([]);
  });

  test("the staff gate's not found, to an account with no staff role", async () => {
    const { cookie } = await signedInHolder();
    serveRequestWith(cookie, { ip: nextTestIp() });

    expect(await requireStaff({ route: "/backoffice" })).toEqual({
      status: "not_found",
    });
    expect(await sentEvents()).toEqual([]);
  });

  test("the staff gate's forbidden, to an instructor without the capability", async () => {
    const { cookie } = await signedInStaff("instructor");
    serveRequestWith(cookie, { ip: nextTestIp() });

    expect(
      await requireStaff({
        route: "/backoffice/equipe/convite",
        capability: "user:manage",
      }),
    ).toEqual({ status: "forbidden" });
    expect(await sentEvents()).toEqual([]);
  });

  describe("the staff gate's reauth, to a staff session past its 12 hours", () => {
    // Only Date is faked: the database driver keeps its real timers.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-11-24T13:05:30.000Z"));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    test("sends no event", async () => {
      const { cookie } = await signedInStaff("admin");
      vi.setSystemTime(new Date("2026-11-25T01:05:31.000Z"));
      serveRequestWith(cookie, { ip: nextTestIp() });

      expect(await requireStaff({ route: "/backoffice" })).toEqual({
        status: "reauth",
      });
      expect(await sentEvents()).toEqual([]);
    });
  });
});

describe("an unexpected failure of a route sends one event to Sentry (B4.5)", () => {
  // The application role loses the right to add login identities while the
  // test runs, so the database refuses the write, inside the user's
  // transaction.
  beforeEach(async () => {
    await owner`revoke insert on app.account from dg_app`;
  });

  afterEach(async () => {
    await owner`grant insert on app.account to dg_app`;
  });

  test("a sign-up whose login identity write fails", async () => {
    const form = holder();

    const { result: response } = await printedDuring(() =>
      post("/sign-up/email", form),
    );

    expect(response.status).toBe(500);
    const events = await sentEvents();
    expect(events).toMatchObject([
      {
        level: "error",
        tags: { event: "auth-request-failed" },
        exception: {
          values: [{ value: expect.stringMatching(/ \(42501\)$/) as unknown }],
        },
      },
    ]);
    expect(JSON.stringify(events)).not.toContain(form.email);
  });
});

// What a response answers, as the client reads it.
async function answerOf(response: Response) {
  return { status: response.status, body: await response.text() };
}

// Runs this while the application role lacks a right on a table, so the
// database refuses what needs it, with nothing printed to the terminal.
async function without<T>(
  right: "insert" | "update" | "delete",
  table: string,
  run: () => Promise<T>,
) {
  await owner.unsafe(`revoke ${right} on app.${table} from dg_app`);
  try {
    return (await printedDuring(run)).result;
  } finally {
    await owner.unsafe(`grant ${right} on app.${table} to dg_app`);
  }
}

// That exactly one event left for Sentry, this one, with none of these values.
async function expectOneEvent(event: string, personal: string[]) {
  const events = await sentEvents();
  expect(events.map(({ tags }) => tags?.event)).toEqual([event]);
  const sent = JSON.stringify(events);
  for (const value of personal) expect(sent).not.toContain(value);
  return events[0];
}

// The failure a swallowed one's event says: the database's refusal, by its name
// and code alone.
const refusedByTheDatabase = {
  level: "error",
  exception: {
    values: [{ value: expect.stringMatching(/^\w+ \(42501\)$/) as unknown }],
  },
};

// The failures the app catches and goes on from, answering as if they had not
// happened (B4.4, B4.5): no answer tells anyone of them, so each is an event.
describe("a failure the app goes on from sends one event to Sentry, and the answer is the same", () => {
  function requestReset(email: string, ip = nextTestIp()) {
    return post(
      "/request-password-reset",
      { email, redirectTo: "/redefinir-senha" },
      { ip },
    );
  }

  // A holder, and the token of a password reset link sent to their e-mail.
  async function holderWithResetLink() {
    const { email, userId } = await signedInHolder();
    await fakeMailer.reset();
    await requestReset(email);
    await fakeMailer.settled();
    return {
      email,
      userId,
      token: await resetTokenOf(linkOf(fakeMailer.sent[0])),
    };
  }

  const newPassword = "senha-nova-de-teste-2";

  function reset(token: string, ip = nextTestIp()) {
    return post("/reset-password", { token, newPassword }, { ip });
  }

  // What a password reset answers when nothing fails.
  async function healthyReset() {
    const { token } = await holderWithResetLink();
    return answerOf(await reset(token));
  }

  test("a password reset request whose record fails", async () => {
    const { email } = await signedInHolder();
    const ip = nextTestIp();
    const healthy = await answerOf(await requestReset(email));

    const answer = await without("insert", "security_events", async () =>
      answerOf(await requestReset(email, ip)),
    );

    expect(healthy.status).toBe(200);
    expect(answer).toEqual(healthy);
    expect(
      await expectOneEvent("password-reset-request-record-failed", [email, ip]),
    ).toMatchObject(refusedByTheDatabase);
  });

  test("a password reset whose second revocation of the sessions fails", async () => {
    const healthy = await healthyReset();
    const { email, userId, token } = await holderWithResetLink();
    const ip = nextTestIp();
    // The reset waits at its new password's write, past its transaction's own
    // revocation, so the right goes only for the one after the commit.
    const gate = await closedGate(owner, "update", "account", userId);
    try {
      const resetting = reset(token, ip);
      await gate.reached();

      const answer = await without("delete", "session", async () => {
        await gate.open();
        return answerOf(await resetting);
      });

      expect(healthy.status).toBe(200);
      expect(answer).toEqual(healthy);
    } finally {
      await removeGate(owner, gate);
    }
    expect(
      await expectOneEvent("password-reset-sessions-revoke-failed", [
        email,
        ip,
        token,
      ]),
    ).toMatchObject(refusedByTheDatabase);
  });

  test.each([
    {
      name: "whose failed sign-ins cannot be cleared",
      right: "delete",
      table: "sign_in_failures",
      event: "password-reset-failed-sign-ins-clear-failed",
    },
    {
      name: "whose e-mail cannot be marked as verified",
      right: "update",
      table: '"user"',
      event: "password-reset-email-verify-failed",
    },
    {
      name: "whose record fails",
      right: "insert",
      table: "security_events",
      event: "password-reset-record-failed",
    },
  ] as const)("a password reset $name", async ({ right, table, event }) => {
    const healthy = await healthyReset();
    const { email, token } = await holderWithResetLink();
    const ip = nextTestIp();

    const answer = await without(right, table, async () =>
      answerOf(await reset(token, ip)),
    );

    expect(healthy.status).toBe(200);
    expect(answer).toEqual(healthy);
    expect(await expectOneEvent(event, [email, ip, token])).toMatchObject(
      refusedByTheDatabase,
    );
  });

  test("an invite whose link cannot be made", async () => {
    const admin = await signedInStaff("admin");
    serveRequestWith(admin.cookie, { ip: nextTestIp() });
    const email = "convidada-inesperada@example.com";

    const result = await without("insert", "verification", () =>
      inviteStaff({ name: "Ana Fictícia", email, roles: ["instructor"] }),
    );

    expect(result).toEqual({ status: "invited" });
    expect(
      await expectOneEvent("staff-invite-link-send-failed", [
        email,
        "Ana Fictícia",
      ]),
    ).toMatchObject(refusedByTheDatabase);
  });

  test("a refusal of the staff gate whose record fails", async () => {
    const { cookie, email } = await signedInHolder();
    const ip = nextTestIp();
    serveRequestWith(cookie, { ip });

    const result = await without("insert", "security_events", () =>
      requireStaff({ route: "/backoffice" }),
    );

    expect(result).toEqual({ status: "not_found" });
    expect(
      await expectOneEvent("staff-gate-refusal-record-failed", [email, ip]),
    ).toMatchObject(refusedByTheDatabase);
  });
});

// The same two failures of a sign-in, by the answer they end in (B4.4).
describe("a write of a sign-in that fails sends one event to Sentry", () => {
  const wrongPassword = "senha-errada-de-teste-3";

  function signIn(email: string, password: string, ip = nextTestIp()) {
    return post("/sign-in/email", { email, password }, { ip });
  }

  const writes = [
    {
      name: "the failed sign-ins in a row",
      table: "sign_in_failures",
      event: "sign-in-failed-sign-ins-update-failed",
    },
    {
      name: "the security log's record",
      table: "security_events",
      event: "sign-in-record-failed",
    },
  ] as const;

  const signInFailed = {
    code: "SIGN_IN_FAILED",
    message: "Não foi possível entrar. Tente de novo.",
  };

  test.each(writes)(
    "its own, when the sign-in is refused with 401: $name",
    async ({ table, event }) => {
      const { email } = await signedInHolder();
      const ip = nextTestIp();

      const answer = await without("insert", table, async () =>
        answerOf(await signIn(email, wrongPassword, ip)),
      );

      expect(answer.status).toBe(401);
      expect(JSON.parse(answer.body)).toEqual(signInFailed);
      expect(await expectOneEvent(event, [email, ip])).toMatchObject(
        refusedByTheDatabase,
      );
    },
  );

  test("its own, when the account's lock refuses the sign-in: the security log's record", async () => {
    const { email } = await signedInHolder();
    for (let failure = 1; failure <= 5; failure += 1) {
      expect((await signIn(email, wrongPassword)).status).toBe(401);
    }
    const ip = nextTestIp();

    const answer = await without("insert", "security_events", async () =>
      answerOf(await signIn(email, holderPassword, ip)),
    );

    expect(answer.status).toBe(401);
    expect(JSON.parse(answer.body)).toEqual(signInFailed);
    expect(
      await expectOneEvent("sign-in-record-failed", [email, ip]),
    ).toMatchObject(refusedByTheDatabase);
  });

  // The failed sign-ins are deleted, not added to, once a session exists.
  test.each([
    { ...writes[0], right: "delete" },
    { ...writes[1], right: "insert" },
  ] as const)(
    "the handler's, when its session had been created and it answers 500: $name",
    async ({ table, right }) => {
      const { email } = await signedInHolder();
      const ip = nextTestIp();

      const answer = await without(right, table, async () =>
        answerOf(await signIn(email, holderPassword, ip)),
      );

      expect(answer.status).toBe(500);
      expect(JSON.parse(answer.body)).toEqual(signInFailed);
      await expectOneEvent("auth-request-server-error", [email, ip]);
    },
  );
});

// A request that has failed already cleans up after itself. When that fails
// too, the request keeps its one event, the handler's: what is left goes on its
// own, the session by its expiry and the account by the daily job.
describe("a cleanup that fails in a request that has failed already sends no event of its own", () => {
  test("the session of a sign-in whose record failed", async () => {
    const { email, userId } = await signedInHolder();

    const response = await without("insert", "security_events", () =>
      without("delete", "session", () =>
        post("/sign-in/email", { email, password: holderPassword }),
      ),
    );

    expect(response.status).toBe(500);
    // The sign-up's session, and the one the sign-in could not delete.
    expect(
      await owner`
        select count(*)::int as sessions from app.session
        where user_id = ${userId}`,
    ).toEqual([{ sessions: 2 }]);
    await expectOneEvent("auth-request-server-error", [email]);
  });

  test("the account of a sign-up whose holder's profile failed", async () => {
    const form = holder();

    const response = await without("insert", "profiles", () =>
      without("delete", '"user"', () => post("/sign-up/email", form)),
    );

    expect(response.status).toBe(500);
    expect(
      await owner`
        select email from app."user" where email = ${form.email}`,
    ).toEqual([{ email: form.email }]);
    await expectOneEvent("auth-request-server-error", [form.email]);
  });
});
