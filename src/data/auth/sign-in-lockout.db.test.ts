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
import { auth } from "@/data/auth";
import { testBaseUrl } from "@/test/base-url";
import { printedDuring } from "@/test/console";
import { logged, logRecordsIn } from "@/test/log";
import { connect, testDatabase } from "@/test/db/test-database";
import { closedGate, type Gate, removeGate } from "@/test/db/write-gate";
import { nextTestIp } from "@/test/ip";
import { fakeMailer, linkOf, resetTokenOf } from "@/test/mailer";
import { holderPassword, signedInHolder } from "@/test/request";
import { holderName } from "@/test/sign-up";
import { staffUser } from "@/test/staff";

// Seam 1: the Better Auth HTTP handler, in the process, over the test database.
// The rate limit counts per IP, so each attempt comes from its own simulated
// IP, and only the account's lockout can refuse it. The code under test
// connects as the application role; this file reads the rows and cleans up as
// the migrations role, which owns the tables.
const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events cascade`;
});

afterAll(async () => {
  await owner.end();
});

// The instant each test starts at. Only Date is faked: the database driver
// keeps its real timers, and the lockout, like the rate limit, reads the time
// through Date.
const instant = new Date("2026-11-24T13:05:30.000Z");

// Every test starts at the same instant, so each starts with the day's budget
// of lock warnings whole (NF-B3); the budget's own tests are in
// sign-in-lock-warning-budget.db.test.ts.
beforeEach(async () => {
  await owner`truncate app.daily_counts`;
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(instant);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// The clock, this many seconds after the instant.
function secondsLater(seconds: number) {
  vi.setSystemTime(instant.getTime() + seconds * 1000);
}

// A request from the app's own page, unless another origin is given.
function post(
  path: string,
  body: Record<string, unknown>,
  { ip = nextTestIp(), origin = testBaseUrl } = {},
) {
  return auth.handler(
    new Request(`${testBaseUrl}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        "x-forwarded-for": ip,
        "user-agent": "Mozilla/5.0 (Navegador Fictício)",
      },
      body: JSON.stringify(body),
    }),
  );
}

function signIn(email: string, password: string, ip?: string) {
  return post("/sign-in/email", { email, password }, { ip });
}

const wrongPassword = "outra-senha-errada";

// This many failed sign-ins in a row, each refused as a wrong password.
async function failSignIns(email: string, failures: number) {
  for (let failure = 1; failure <= failures; failure += 1) {
    expect((await signIn(email, wrongPassword)).status).toBe(401);
  }
}

// A holder, with the password they sign in with.
async function holderUser() {
  const { email, userId } = await signedInHolder();
  return { email, userId, password: holderPassword };
}

describe("the lockout of an account after failed sign-ins in a row (A2.15)", () => {
  test.each([
    ["a holder", holderUser],
    ["an instructor", () => staffUser("instructor")],
    ["an admin", () => staffUser("admin")],
  ])(
    "of %s: the 5th failure locks its sign-in for 1 minute",
    async (_, account) => {
      const { email, password } = await account();
      await failSignIns(email, 5);

      secondsLater(59);
      expect((await signIn(email, password)).status).toBe(401);
      secondsLater(61);
      expect((await signIn(email, password)).status).toBe(200);
    },
  );

  test("4 failures in a row lock nothing: the right password still signs in", async () => {
    const { email, password } = await holderUser();
    await failSignIns(email, 4);

    expect((await signIn(email, password)).status).toBe(200);
  });

  test("each failure after a lock locks it for longer: 5 minutes, then 15, the ceiling", async () => {
    const { email, password } = await holderUser();
    await failSignIns(email, 5);

    // The 6th failure, once the first lock has ended, locks for 5 minutes.
    secondsLater(61);
    await failSignIns(email, 1);
    secondsLater(61 + 5 * 60 - 1);
    expect((await signIn(email, password)).status).toBe(401);

    // The 7th, once that one has ended, for 15 minutes.
    secondsLater(61 + 5 * 60 + 1);
    await failSignIns(email, 1);
    const seventh = 61 + 5 * 60 + 1;
    secondsLater(seventh + 15 * 60 - 1);
    expect((await signIn(email, password)).status).toBe(401);

    // The 8th, for 15 minutes again: the ceiling.
    secondsLater(seventh + 15 * 60 + 1);
    await failSignIns(email, 1);
    const eighth = seventh + 15 * 60 + 1;
    secondsLater(eighth + 15 * 60 - 1);
    expect((await signIn(email, password)).status).toBe(401);
    secondsLater(eighth + 15 * 60 + 1);
    expect((await signIn(email, password)).status).toBe(200);
  });
});

type StoredEvent = {
  event: string;
  user_id: string | null;
  ip: string | null;
  user_agent: string | null;
  route: string;
  details: unknown;
  count: number;
  first_at: Date;
  last_at: Date;
};

// The rows of the security log, oldest first.
function securityEvents() {
  return owner<StoredEvent[]>`
    select event, user_id, ip, user_agent, route, details, count, first_at,
      last_at
    from app.security_events order by first_at, id`;
}

describe("the security log of a lockout (A5.1)", () => {
  beforeEach(async () => {
    await owner`truncate app.security_events`;
  });

  test("gains an account_locked row for the failure that starts the lock, with the time, the account, the full IP, the user agent and the lock's minutes", async () => {
    const { email, userId } = await holderUser();
    await failSignIns(email, 4);
    const ip = nextTestIp();

    await signIn(email, wrongPassword, ip);

    expect(
      (await securityEvents()).filter(
        ({ event }) => event === "account_locked",
      ),
    ).toEqual([
      {
        event: "account_locked",
        user_id: userId,
        ip,
        user_agent: "Mozilla/5.0 (Navegador Fictício)",
        route: "/sign-in/email",
        details: { lockMinutes: 1 },
        count: 1,
        first_at: instant,
        last_at: instant,
      },
    ]);
  });

  test("gains one account_locked row for each lock, with its minutes: 1, then 5, then 15", async () => {
    const { email } = await holderUser();
    await failSignIns(email, 5);
    secondsLater(61);
    await failSignIns(email, 1);
    secondsLater(61 + 5 * 60 + 1);
    await failSignIns(email, 1);

    expect(
      await owner`
        select details, count from app.security_events
        where event = 'account_locked' order by first_at`,
    ).toEqual([
      { details: { lockMinutes: 1 }, count: 1 },
      { details: { lockMinutes: 5 }, count: 1 },
      { details: { lockMinutes: 15 }, count: 1 },
    ]);
  });

  test.each([
    ["the right password", holderPassword],
    ["a wrong password", wrongPassword],
  ])(
    "gains exactly one sign_in_failed row, with the reason sign_in_locked, for a sign-in with %s refused during the lock, and the failures in a row and the end of the lock stay as they were (B7.1)",
    async (_, tried) => {
      const { email, userId, password } = await holderUser();
      await failSignIns(email, 5);
      const before = await securityEvents();
      const failuresBefore = await failuresAndLastOf(userId);
      const ip = nextTestIp();

      secondsLater(30);
      expect((await signIn(email, tried, ip)).status).toBe(401);

      const at = new Date(instant.getTime() + 30_000);
      expect(await securityEvents()).toEqual([
        ...before,
        {
          event: "sign_in_failed",
          user_id: userId,
          ip,
          user_agent: "Mozilla/5.0 (Navegador Fictício)",
          route: "/sign-in/email",
          details: { reason: "sign_in_locked" },
          count: 1,
          first_at: at,
          last_at: at,
        },
      ]);
      expect(await failuresAndLastOf(userId)).toEqual(failuresBefore);
      // The lock still ends 1 minute after the 5th failure.
      secondsLater(61);
      expect((await signIn(email, password)).status).toBe(200);
    },
  );
});

// The failed sign-ins in a row of an account, and when the last one counted.
function failuresAndLastOf(userId: string) {
  return owner<{ failures: number; last_failed_at: Date }[]>`
    select failures, last_failed_at from app.sign_in_failures
    where user_id = ${userId}`;
}

// The token of a password reset for this e-mail, which the app's page receives
// once its link is opened. The message is the last one to the e-mail: the
// sign-up sent its confirmation before.
async function resetTokenFor(email: string) {
  await post("/request-password-reset", {
    email,
    redirectTo: "/redefinir-senha",
  });
  const message = fakeMailer.sent.filter(({ to }) => to === email).at(-1);
  if (message === undefined) throw new Error("No password reset e-mail");
  return resetTokenOf(linkOf(message));
}

// A password reset by the e-mail's link, as the app's page completes it.
async function resetPassword(email: string, newPassword: string) {
  const token = await resetTokenFor(email);
  const reset = await post("/reset-password", { token, newPassword });
  expect(reset.status).toBe(200);
}

// That the next lock is the first one again: 4 failures leave the sign-in
// open, and the 5th locks it for 1 minute only.
async function expectFirstLockNext(email: string, password: string) {
  await failSignIns(email, 5);
  const fifth = Date.now();
  vi.setSystemTime(fifth + 59_000);
  expect((await signIn(email, password)).status).toBe(401);
  vi.setSystemTime(fifth + 61_000);
  expect((await signIn(email, password)).status).toBe(200);
}

describe("the failed sign-ins of an account, counted again from zero (A2.17)", () => {
  test("after a sign-in with the right password: the next lock is the first one, for 1 minute", async () => {
    const { email, password } = await holderUser();
    await failSignIns(email, 5);
    secondsLater(61);
    await failSignIns(email, 1);
    secondsLater(61 + 5 * 60 + 1);
    expect((await signIn(email, password)).status).toBe(200);

    await expectFirstLockNext(email, password);
  });

  test("after a password reset: a locked account signs in at once with the new password, and the next lock is the first one", async () => {
    const { email } = await holderUser();
    const newPassword = "senha-nova-de-teste-2";
    await failSignIns(email, 5);
    secondsLater(61);
    await failSignIns(email, 1);
    // Within the 5 minutes of the second lock.
    secondsLater(61 + 60);

    await resetPassword(email, newPassword);

    expect((await signIn(email, newPassword)).status).toBe(200);
    await expectFirstLockNext(email, newPassword);
  });
});

// The failed sign-ins in a row of an account, as the lockout counts them.
async function failuresOf(userId: string) {
  return owner<{ failures: number }[]>`
    select failures from app.sign_in_failures where user_id = ${userId}`;
}

// A sign-in with the old password that Better Auth checked before a password
// reset committed is refused as a wrong password once its session exists
// (A3.6), and is recorded as one.
describe("a sign-in with the old password, refused after a password reset that crossed it", () => {
  let gate: Gate | undefined;

  afterEach(async () => {
    await removeGate(owner, gate);
    gate = undefined;
  });

  test("counts as a failure in a row, as a wrong password does", async () => {
    const { email, userId, password } = await holderUser();
    const token = await resetTokenFor(email);
    // The sign-in has checked the old password, and waits at its session's
    // write until the reset has answered.
    gate = await closedGate(owner, "insert", "session", userId);
    const signingIn = signIn(email, password);
    await gate.reached();
    const reset = await post("/reset-password", {
      token,
      newPassword: "senha-nova-de-teste-2",
    });
    expect(reset.status).toBe(200);

    await gate.open();

    expect((await signingIn).status).toBe(401);
    expect(await failuresOf(userId)).toEqual([{ failures: 1 }]);
  });
});

// Wrong passwords sent to one account at the same time, each from its own
// simulated IP, so the rate limit refuses none of them.
describe("failed sign-ins of one account at the same time (A2.18)", () => {
  let gate: Gate | undefined;

  afterEach(async () => {
    await removeGate(owner, gate);
    gate = undefined;
  });

  test("each count: 5 at once leave the counter at 5, and only the one that gets the 5th back starts a lock, for 1 minute", async () => {
    const { email, userId } = await holderUser();
    // The five counts wait at the counter's write together, then go on at
    // once.
    gate = await closedGate(owner, "insert", "sign_in_failures", userId);
    const signingIn = Promise.all(
      Array.from({ length: 5 }, () => signIn(email, wrongPassword)),
    );
    await gate.reached(5);

    await gate.open();
    const responses = await signingIn;

    expect(responses.map(({ status }) => status)).toEqual([
      401, 401, 401, 401, 401,
    ]);
    expect(await failuresOf(userId)).toEqual([{ failures: 5 }]);
    expect(
      await owner`
        select details, count from app.security_events
        where event = 'account_locked' and user_id = ${userId}`,
    ).toEqual([{ details: { lockMinutes: 1 }, count: 1 }]);
  });
});

// The subject of the security warning a lock sends its account's holder.
const lockWarningSubject = "Aviso de segurança: login bloqueado";

// The security warnings sent so far, once every send started has ended.
async function lockWarnings() {
  await fakeMailer.settled();
  return fakeMailer.sent.filter(
    ({ subject }) => subject === lockWarningSubject,
  );
}

// This many more failures in a row, each once the lock before it has ended,
// so each counts: an attempt during a lock counts none. 15 minutes is the
// longest lock.
async function failAfterEachLock(email: string, failures: number) {
  for (let failure = 1; failure <= failures; failure += 1) {
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1_000);
    await failSignIns(email, 1);
  }
}

describe("the security warning of a lock, one per sequence of failures (B7.3)", () => {
  test("7 failures in a row, with attempts refused during the locks, send exactly one warning, to the account's e-mail", async () => {
    const { email, userId, password } = await holderUser();

    await failSignIns(email, 5);
    // Attempts refused during the lock count no failure and send nothing.
    secondsLater(30);
    expect((await signIn(email, password)).status).toBe(401);
    expect((await signIn(email, wrongPassword)).status).toBe(401);
    await failAfterEachLock(email, 2);

    expect(await failuresOf(userId)).toEqual([{ failures: 7 }]);
    expect((await lockWarnings()).map(({ to }) => to)).toEqual([email]);
  });

  test("sign-ins that type the e-mail in capitals warn the account's own e-mail", async () => {
    const { email } = await holderUser();

    await failSignIns(email.toUpperCase(), 5);

    expect((await lockWarnings()).map(({ to }) => to)).toEqual([email]);
  });

  describe("with two failures at the same time from 4", () => {
    let gate: Gate | undefined;

    afterEach(async () => {
      await removeGate(owner, gate);
      gate = undefined;
    });

    test("one gets the 5th back and the other the 6th, and exactly one warning is sent", async () => {
      const { email, userId } = await holderUser();
      await failSignIns(email, 4);
      // The two counts wait at the counter's write together, then go on at
      // once.
      gate = await closedGate(owner, "insert", "sign_in_failures", userId);
      const signingIn = Promise.all([
        signIn(email, wrongPassword),
        signIn(email, wrongPassword),
      ]);
      await gate.reached(2);

      await gate.open();
      const responses = await signingIn;

      expect(responses.map(({ status }) => status)).toEqual([401, 401]);
      expect(await failuresOf(userId)).toEqual([{ failures: 6 }]);
      expect(await lockWarnings()).toHaveLength(1);
    });
  });

  test("after a sign-in with the right password, 5 more failures send the 2nd warning", async () => {
    const { email, password } = await holderUser();
    await failSignIns(email, 5);
    secondsLater(61);
    expect((await signIn(email, password)).status).toBe(200);

    await failSignIns(email, 5);

    expect(await lockWarnings()).toHaveLength(2);
  });

  test("after a password reset, 5 more failures send the next warning", async () => {
    const { email } = await holderUser();
    await failSignIns(email, 5);
    // Within the lock.
    secondsLater(30);
    await resetPassword(email, "senha-nova-de-teste-2");

    await failSignIns(email, 5);

    expect(await lockWarnings()).toHaveLength(2);
  });

  test("says when the 5th failure was, in Brasília's time and saying so, and the way to 'Esqueci minha senha', and nothing of the attempts or of the holder", async () => {
    const { email } = await holderUser();
    await failSignIns(email, 4);
    const ip = nextTestIp();
    vi.setSystemTime(new Date("2026-12-06T01:30:00.000Z"));

    await signIn(email, wrongPassword, ip);

    const [warning] = await lockWarnings();
    expect(warning.to).toBe(email);
    expect(warning.text).toContain(
      "às 22:30 de 05/12/2026, horário de Brasília",
    );
    expect(warning.text).toContain('"Esqueci minha senha"');
    expect(linkOf(warning)).toBe(`${testBaseUrl}/esqueci-a-senha`);
    expect(warning.text).not.toContain(ip);
    expect(warning.text).not.toContain("Navegador Fictício");
    expect(warning.text).not.toMatch(/\b5\b|cinco|tentativas/);
    expect(warning.text).not.toContain(email);
    expect(warning.text).not.toContain(holderName);
  });

  test("goes once the sign-in has answered: the answer does not wait for the send", async () => {
    const { email } = await holderUser();
    await failSignIns(email, 4);
    fakeMailer.hold();

    const response = await signIn(email, wrongPassword);

    expect(response.status).toBe(401);
    expect(fakeMailer.inFlight).toBe(1);
    await fakeMailer.release();
    expect(await lockWarnings()).toHaveLength(1);
  });

  test("whose send fails, leaves the sign-in's answer as it was, logs the failure as an error of the mailer without the recipient, and is not sent again", async () => {
    const { email } = await holderUser();
    await failSignIns(email, 4);
    fakeMailer.failWith(new Error(`Daily limit reached sending to ${email}`));

    const { result: response, printed } = await printedDuring(async () => {
      const answer = await signIn(email, wrongPassword);
      await fakeMailer.settled();
      return answer;
    });

    expect(await answerOf(response)).toEqual({
      status: 401,
      body: {
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "Invalid email or password",
      },
    });
    expect(logRecordsIn(printed)).toContainEqual(
      logged("email-send-failed", {
        level: "error",
        email_kind: "sign-in lock warning",
        error: "Error",
      }),
    );
    expect(printed).not.toContain(email);
    expect(fakeMailer.inFlight).toBe(0);
    expect(await lockWarnings()).toEqual([]);
    expect(
      fakeMailer.attempted.filter(
        ({ subject }) => subject === lockWarningSubject,
      ),
    ).toHaveLength(1);
  });

  // Better Auth leaves its base URL empty when none is configured, as may be
  // so locally, and a call of its API with no request cannot tell it.
  describe("when the warning's link cannot be built, as with no base URL", () => {
    let configuredBaseUrl: string | undefined;

    afterEach(async () => {
      if (configuredBaseUrl === undefined) return;
      (await auth.$context).baseURL = configuredBaseUrl;
      configuredBaseUrl = undefined;
    });

    test("the 5th failure still answers as a wrong password, records its failure and its lock, and logs the warning's failure as the mailer's without the recipient, sending nothing", async () => {
      const { email, userId } = await holderUser();
      await failSignIns(email, 4);
      await owner`truncate app.security_events`;
      const context = await auth.$context;
      configuredBaseUrl = context.baseURL;
      context.baseURL = "";

      const { result: refusal, printed } = await printedDuring(async () => {
        const answer = await auth.api
          .signInEmail({ body: { email, password: wrongPassword } })
          .then(
            () => null,
            (error: unknown) => error,
          );
        await fakeMailer.settled();
        return answer;
      });

      expect(refusal).toMatchObject({
        statusCode: 401,
        body: { code: "INVALID_EMAIL_OR_PASSWORD" },
      });
      expect(
        (await securityEvents()).map(({ event, user_id, details }) => ({
          event,
          user_id,
          details,
        })),
      ).toEqual([
        {
          event: "sign_in_failed",
          user_id: userId,
          details: { reason: "invalid_credentials" },
        },
        {
          event: "account_locked",
          user_id: userId,
          details: { lockMinutes: 1 },
        },
      ]);
      expect(logRecordsIn(printed)).toContainEqual(
        logged("email-send-failed", {
          level: "error",
          email_kind: "sign-in lock warning",
          error: "TypeError (ERR_INVALID_URL)",
        }),
      );
      expect(printed).not.toContain(email);
      expect(await lockWarnings()).toEqual([]);
    });
  });

  describe("when the security log's write fails at the 5th failure", () => {
    afterEach(async () => {
      await owner`grant insert, update on app.security_events to dg_app`;
    });

    test("the sign-in answers its failure, as a wrong password whose record fails does, and the warning still goes, with the 5th failure's date and time", async () => {
      const { email, userId } = await holderUser();
      await failSignIns(email, 4);
      await owner`revoke insert, update on app.security_events from dg_app`;
      vi.setSystemTime(new Date("2026-12-06T01:30:00.000Z"));

      const { result: response, printed } = await printedDuring(() =>
        signIn(email, wrongPassword),
      );

      expect(await answerOf(response)).toEqual({
        status: 401,
        body: {
          code: "SIGN_IN_FAILED",
          message: "Não foi possível entrar. Tente de novo.",
        },
      });
      expect(logRecordsIn(printed)).toContainEqual(
        logged("sign-in-record-failed", { error: /^\w+ \(42501\)$/ }),
      );
      expect(await failuresOf(userId)).toEqual([{ failures: 5 }]);
      const warnings = await lockWarnings();
      expect(warnings).toHaveLength(1);
      expect(warnings[0].text).toContain(
        "às 22:30 de 05/12/2026, horário de Brasília",
      );
    });
  });
});

// What a sign-in answers, as the client reads it.
async function answerOf(response: Response) {
  return { status: response.status, body: (await response.json()) as unknown };
}

// Better Auth's own password functions, which its sign-in calls: the check of
// the password against the account's hash, and the hash it computes for an
// e-mail without an account. Both are slow on purpose.
async function passwordWork() {
  const { password: passwords } = await auth.$context;
  return [vi.spyOn(passwords, "verify"), vi.spyOn(passwords, "hash")];
}

describe("a sign-in to a locked account (B7.1, B7.2)", () => {
  test("answers as a wrong password on the same account does, in status, code and message, with the right password and a wrong one", async () => {
    const { email, password } = await holderUser();
    await failSignIns(email, 4);
    // The 5th failure is answered as a wrong password, and starts the lock.
    const beforeTheLock = await answerOf(await signIn(email, wrongPassword));
    secondsLater(30);

    const right = await answerOf(await signIn(email, password));
    const wrong = await answerOf(await signIn(email, wrongPassword));

    expect(right).toEqual(beforeTheLock);
    expect(wrong).toEqual(beforeTheLock);
    expect(beforeTheLock).toEqual({
      status: 401,
      body: {
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "Invalid email or password",
      },
    });
  });

  // Better Auth refuses a password longer than 128 characters before it reads
  // the account, on any account, so a wrong password that long gets the same
  // answer whether the account is locked or not.
  test("with a password longer than 128 characters, answers as Better Auth answers it on any account, without hashing it", async () => {
    const { email } = await holderUser();
    const tooLong = "x".repeat(129);
    const unlocked = await answerOf(await signIn(email, tooLong));
    await failSignIns(email, 5);
    const [, hash] = await passwordWork();
    secondsLater(30);

    const locked = await answerOf(await signIn(email, tooLong));

    expect(locked).toEqual(unlocked);
    expect(locked).toEqual({
      status: 400,
      body: { code: "PASSWORD_TOO_LONG", message: "Password too long" },
    });
    expect(hash).not.toHaveBeenCalled();
  });

  // Better Auth refuses an e-mail its check does not take before it reads the
  // account. No account it creates has one, so the account here gets one after
  // its lock has started.
  test("with an e-mail Better Auth's check refuses, answers as Better Auth answers it on any account, without hashing the password", async () => {
    const { email, userId, password } = await holderUser();
    await failSignIns(email, 5);
    const malformed = email.replace("@", "..@");
    await owner`update app."user" set email = ${malformed} where id = ${userId}`;
    const [, hash] = await passwordWork();
    secondsLater(30);

    expect(await answerOf(await signIn(malformed, password))).toEqual({
      status: 400,
      body: { code: "INVALID_EMAIL", message: "Invalid email" },
    });
    expect(hash).not.toHaveBeenCalled();
  });

  // Better Auth validates the whole body before its sign-in starts, on any
  // account, so a body it refuses gets the same answer whether the account is
  // locked or not, even with the right password.
  test.each([
    ["a remember-me that is not true or false", { rememberMe: "x" }],
    ["a return address that is a number", { callbackURL: 0 }],
    ["a return address that is null", { callbackURL: null }],
  ])(
    "with %s, answers as Better Auth answers it on any account, without hashing the password, and records nothing",
    async (_, refused) => {
      const { email, password } = await holderUser();
      const tried = { email, password, ...refused };
      const unlocked = await answerOf(await post("/sign-in/email", tried));
      await failSignIns(email, 5);
      const before = await securityEvents();
      const [, hash] = await passwordWork();
      secondsLater(30);

      const locked = await answerOf(await post("/sign-in/email", tried));

      expect(locked).toEqual(unlocked);
      expect(locked).toMatchObject({
        status: 400,
        body: { code: "VALIDATION_ERROR" },
      });
      expect(hash).not.toHaveBeenCalled();
      expect(await securityEvents()).toEqual(before);
    },
  );

  // Better Auth checks the origin of a sign-in sent without a cookie before
  // its sign-in starts, on any account (its protection against a form on
  // another site), so the same answer comes whether the account is locked or
  // not, even with the right password.
  test("from another site's origin, answers as Better Auth answers it on any account, without hashing the password, and records nothing", async () => {
    const { email, password } = await holderUser();
    const fromAnotherSite = () =>
      post(
        "/sign-in/email",
        { email, password },
        { origin: "https://evil.example" },
      );
    const unlocked = await answerOf(await fromAnotherSite());
    await failSignIns(email, 5);
    const before = await securityEvents();
    const [, hash] = await passwordWork();
    secondsLater(30);

    const locked = await answerOf(await fromAnotherSite());

    expect(locked).toEqual(unlocked);
    expect(locked).toMatchObject({
      status: 403,
      body: { code: "INVALID_ORIGIN" },
    });
    expect(hash).not.toHaveBeenCalled();
    expect(await securityEvents()).toEqual(before);
  });

  test("sets no session cookie with the right password", async () => {
    const { email, password } = await holderUser();
    await failSignIns(email, 5);
    secondsLater(30);

    const response = await signIn(email, password);

    expect(response.headers.getSetCookie()).toEqual([]);
  });
});

describe("the work of a sign-in to a locked account (B7.2)", () => {
  test("checks no password, right or wrong, and hashes the password it was sent once per attempt, as for an e-mail without an account", async () => {
    const { email, password } = await holderUser();
    await failSignIns(email, 4);
    const [verify, hash] = await passwordWork();
    // The 5th failure is checked as any other, and starts the lock.
    await failSignIns(email, 1);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(hash).not.toHaveBeenCalled();
    verify.mockClear();
    secondsLater(30);

    await signIn(email, password);
    await signIn(email, wrongPassword);

    expect(verify).not.toHaveBeenCalled();
    expect(hash.mock.calls).toEqual([[password], [wrongPassword]]);
  });
});

// The sessions of an account, and its occurrences in the security log.
async function recordsOf(userId: string) {
  const [records] = await owner<{ sessions: number; occurrences: number }[]>`
    select
      (select count(*)::int from app.session where user_id = ${userId})
        as sessions,
      (select coalesce(sum(count), 0)::int from app.security_events
        where user_id = ${userId}) as occurrences`;
  return records;
}

describe("a sign-in whose update of the failed sign-ins fails", () => {
  // The application role loses the right to change the failed sign-ins while
  // each test runs, so the database refuses the count and its clearing. It
  // still reads them, so the lockout's own check runs.
  beforeEach(async () => {
    await owner`revoke insert, update, delete on app.sign_in_failures from dg_app`;
  });

  afterEach(async () => {
    await owner`grant insert, update, delete on app.sign_in_failures to dg_app`;
  });

  test.each([
    ["the right password", holderPassword],
    ["a wrong password", wrongPassword],
  ])(
    "with %s answers the sign-in's failure, leaves no new session, no cookie and no occurrence, and logs it without the e-mail (NF-2, RNF-OBS-01)",
    async (_, tried) => {
      const { email, userId } = await holderUser();
      const before = await recordsOf(userId);

      const { result: response, printed } = await printedDuring(() =>
        signIn(email, tried),
      );

      expect(await response.json()).toMatchObject({ code: "SIGN_IN_FAILED" });
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(await recordsOf(userId)).toEqual(before);
      expect(logRecordsIn(printed)).toContainEqual(
        logged("sign-in-failed-sign-ins-update-failed", {
          error: /^\w+ \(42501\)$/,
        }),
      );
      expect(printed).not.toContain(email);
    },
  );
});

describe("a sign-in to a locked account whose record in the security log fails", () => {
  // The application role loses the right to write the security log once the
  // account is locked, so the database refuses the refused attempt's row.
  afterEach(async () => {
    await owner`grant insert, update on app.security_events to dg_app`;
  });

  test("answers as a wrong password whose record fails does, sets no cookie, leaves the failures in a row as they were, and logs it as that one does, without the e-mail (B7.2, RNF-OBS-01)", async () => {
    const { email, userId, password } = await holderUser();
    const unlocked = await holderUser();
    await failSignIns(email, 5);
    const failuresBefore = await failuresAndLastOf(userId);
    await owner`revoke insert, update on app.security_events from dg_app`;
    secondsLater(30);
    const wrong = await printedDuring(() =>
      signIn(unlocked.email, wrongPassword),
    );

    const { result: response, printed } = await printedDuring(() =>
      signIn(email, password),
    );

    expect(response.headers.getSetCookie()).toEqual([]);
    const locked = await answerOf(response);
    expect(locked).toEqual(await answerOf(wrong.result));
    expect(locked).toEqual({
      status: 401,
      body: {
        code: "SIGN_IN_FAILED",
        message: "Não foi possível entrar. Tente de novo.",
      },
    });
    expect(await failuresAndLastOf(userId)).toEqual(failuresBefore);
    const record = logged("sign-in-record-failed", {
      error: /^\w+ \(42501\)$/,
    });
    expect(logRecordsIn(wrong.printed)).toContainEqual(record);
    expect(logRecordsIn(printed)).toContainEqual(record);
    expect(printed).not.toContain(email);
  });
});

describe("a sign-in whose read of the lockout fails", () => {
  // The application role loses the right to read the failed sign-ins while
  // each test runs, so the database refuses the lockout's check.
  beforeEach(async () => {
    await owner`revoke select on app.sign_in_failures from dg_app`;
  });

  afterEach(async () => {
    await owner`grant select on app.sign_in_failures to dg_app`;
  });

  test("answers a server error before any password is checked, sets no cookie, and logs it without the e-mail (RNF-OBS-01)", async () => {
    const { email, userId } = await holderUser();
    const before = await recordsOf(userId);

    const { result: response, printed } = await printedDuring(() =>
      signIn(email, holderPassword),
    );

    expect(response.status).toBe(500);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await recordsOf(userId)).toEqual(before);
    expect(logRecordsIn(printed)).toContainEqual(
      logged("auth-request-failed", { error: /^\w+ \(42501\)$/ }),
    );
    expect(printed).not.toContain(email);
  });
});

describe("a password reset whose count of the failed sign-ins from zero fails", () => {
  // The application role loses the right to delete the failed sign-ins while
  // each test runs, so the database refuses the clearing after the reset.
  beforeEach(async () => {
    await owner`revoke delete on app.sign_in_failures from dg_app`;
  });

  afterEach(async () => {
    await owner`grant delete on app.sign_in_failures to dg_app`;
  });

  test("still completes the reset, and logs the failure without the e-mail", async () => {
    const { email, userId } = await holderUser();
    await failSignIns(email, 1);

    const { printed } = await printedDuring(() =>
      resetPassword(email, "senha-nova-de-teste-2"),
    );

    expect(logRecordsIn(printed)).toContainEqual(
      logged("password-reset-failed-sign-ins-clear-failed", {
        error: /^\w+ \(42501\)$/,
      }),
    );
    expect(printed).not.toContain(email);
    expect(await failuresOf(userId)).toEqual([{ failures: 1 }]);
  });
});
