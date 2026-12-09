import { randomUUID } from "node:crypto";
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
import { statementsSentDuring } from "@/test/db/statements";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { fakeMailer } from "@/test/mailer";
import { holderPassword, signedInHolder } from "@/test/request";
import { fakeTelemetry } from "@/test/telemetry";

// The budget of this file is 2 warnings a day, so a few sequences of failures
// reach it (NF-B3). The configuration is read when the code under test loads,
// so it is set before the imports run, and restored after the file. The
// default budgets are in env.test.ts.
vi.hoisted(() => {
  vi.stubEnv("SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET", "2");
});

// Seam 1, with the fake telemetry in place of the application's.
vi.mock("@/infra/telemetry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/infra/telemetry")>()),
  telemetry: (await import("@/test/telemetry")).fakeTelemetry.telemetry,
}));

// Seam 1: the Better Auth HTTP handler, in the process, over the test database.
// Each attempt comes from its own simulated IP, so only the account's lockout
// can refuse it. The code under test connects as the application role; this
// file reads the rows and cleans up as the migrations role, which owns the
// tables.
const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit cascade`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await owner.end();
});

// The instant each test starts at. Only Date is faked: the database driver
// keeps its real timers.
const instant = new Date("2026-11-24T13:05:30.000Z");

// Each test starts with no warning taken and an empty security log: the log
// warns through the same telemetry once its own daily cap is reached, and every
// test runs on the same UTC day, so rows left by earlier tests would count
// toward that cap.
beforeEach(async () => {
  await owner`truncate app.daily_counts, app.security_events`;
  fakeTelemetry.warnings.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(instant);
});

afterEach(() => {
  vi.useRealTimers();
});

function signIn(email: string, password: string) {
  return auth.handler(
    new Request(`${testBaseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: testBaseUrl,
        "x-forwarded-for": nextTestIp(),
        "user-agent": "Mozilla/5.0 (Navegador Fictício)",
      },
      body: JSON.stringify({ email, password }),
    }),
  );
}

// A wrong password, made for each run.
const wrongPassword = `errada-${randomUUID()}`;

// What a sign-in answers, as the client reads it.
async function answerOf(response: Response) {
  return { status: response.status, body: (await response.json()) as unknown };
}

// A sequence of failures of a new holder up to the 5th, which starts the
// lock, and the 5th's answer.
async function lockedHolder() {
  const { email, userId } = await signedInHolder();
  for (let failure = 1; failure <= 4; failure += 1) {
    expect((await signIn(email, wrongPassword)).status).toBe(401);
  }
  const fifth = await answerOf(await signIn(email, wrongPassword));
  return { email, userId, fifth };
}

// A locked holder whose warning has been sent or refused before the next
// sequence starts. The budget is taken after the 5th failure's answer, so a
// test about which sequences the budget warns waits for it: otherwise a slow
// count could take its place after the next sequence's.
async function lockedHolderInTurn() {
  const holder = await lockedHolder();
  await fakeMailer.settled();
  return holder;
}

const lockWarningSubject = "Aviso de segurança: login bloqueado";

// The security warnings sent so far, once every send started has ended, by
// their recipients.
async function warnedEmails() {
  await fakeMailer.settled();
  return fakeMailer.sent
    .filter(({ subject }) => subject === lockWarningSubject)
    .map(({ to }) => to);
}

// The rows of account_locked of an account in the security log.
function accountLockedOf(userId: string) {
  return owner<{ count: number }[]>`
    select count from app.security_events
    where event = 'account_locked' and user_id = ${userId}`;
}

// Whether a statement reads or writes the daily counts, where the budget is.
function touchesDailyCounts(statement: string) {
  return statement.includes('"daily_counts"');
}

const budgetReached = (day: string) => ({
  event: "sign-in-lock-warnings-daily-budget-reached",
  context: { day },
});

describe("the daily budget of lock warnings (NF-B3, B7.3)", () => {
  test("with a budget of 2, three sequences send 2 warnings and not the 3rd, the sign-in answers the same in the three, and the budget reached is one telemetry event", async () => {
    const first = await lockedHolderInTurn();
    const second = await lockedHolderInTurn();
    const third = await lockedHolderInTurn();

    expect(await warnedEmails()).toEqual([first.email, second.email]);
    expect(third.fifth).toEqual(first.fifth);
    expect(second.fifth).toEqual(first.fifth);
    expect(first.fifth).toEqual({
      status: 401,
      body: {
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "Invalid email or password",
      },
    });
    // The lock and its record stay, whether the warning went or not.
    expect(await accountLockedOf(third.userId)).toEqual([{ count: 1 }]);
    expect((await signIn(third.email, holderPassword)).status).toBe(401);
    expect(fakeTelemetry.warnings).toEqual([budgetReached("2026-11-24")]);
  });

  test("with one warning left, two warnings at the same time take it once: exactly one is sent", async () => {
    await lockedHolderInTurn();
    fakeMailer.hold();
    const second = await lockedHolder();
    const third = await lockedHolder();

    // Both budgets are taken at once, as the two sends end together.
    await fakeMailer.release();

    const warned = await warnedEmails();
    expect(warned).toHaveLength(2);
    expect([second.email, third.email]).toContain(warned[1]);
    expect(fakeTelemetry.warnings).toEqual([budgetReached("2026-11-24")]);
  });

  test("is taken once the sign-in has answered, in the warning's own task: the 5th failure's answer sends the database nothing of it", async () => {
    const { email } = await signedInHolder();
    for (let failure = 1; failure <= 4; failure += 1) {
      expect((await signIn(email, wrongPassword)).status).toBe(401);
    }
    fakeMailer.hold();

    const answer = await statementsSentDuring(() =>
      signIn(email, wrongPassword),
    );
    const sending = await statementsSentDuring(() => fakeMailer.release());

    expect(answer.result.status).toBe(401);
    expect(answer.statements.filter(touchesDailyCounts)).toEqual([]);
    expect(sending.statements.filter(touchesDailyCounts)).toHaveLength(1);
    expect(await warnedEmails()).toEqual([email]);
  });

  describe("when the budget's count fails", () => {
    afterEach(async () => {
      await owner`grant insert, update on app.daily_counts to dg_app`;
    });

    test("the 5th failure answers as a wrong password, the warning is not sent nor tried again, and the failure goes to the log without the recipient (A3.9)", async () => {
      const { email, userId } = await signedInHolder();
      for (let failure = 1; failure <= 4; failure += 1) {
        expect((await signIn(email, wrongPassword)).status).toBe(401);
      }
      await owner`revoke insert, update on app.daily_counts from dg_app`;

      const { result: fifth, printed } = await printedDuring(async () => {
        const answer = await answerOf(await signIn(email, wrongPassword));
        await fakeMailer.settled();
        return answer;
      });

      expect(fifth).toEqual({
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
          error: /^\w+ \(42501\)$/,
        }),
      );
      expect(printed).not.toContain(email);
      expect(await warnedEmails()).toEqual([]);
      expect(
        fakeMailer.attempted.filter(
          ({ subject }) => subject === lockWarningSubject,
        ),
      ).toHaveLength(1);
      expect(await accountLockedOf(userId)).toEqual([{ count: 1 }]);
    });
  });

  test("is reached once a UTC day, however many warnings it refuses, and starts again the next UTC day", async () => {
    await lockedHolderInTurn();
    await lockedHolderInTurn();
    await lockedHolderInTurn();
    await lockedHolderInTurn();
    expect(fakeTelemetry.warnings).toEqual([budgetReached("2026-11-24")]);

    vi.setSystemTime(new Date("2026-11-25T00:00:01.000Z"));
    const nextDay = [
      await lockedHolderInTurn(),
      await lockedHolderInTurn(),
      await lockedHolderInTurn(),
    ];

    expect((await warnedEmails()).slice(2)).toEqual([
      nextDay[0].email,
      nextDay[1].email,
    ]);
    expect(fakeTelemetry.warnings).toEqual([
      budgetReached("2026-11-24"),
      budgetReached("2026-11-25"),
    ]);
  });

  test("a sequence whose warning the budget refused stays without one after midnight UTC, while a new sequence that day is warned (SEG-6d)", async () => {
    await lockedHolderInTurn();
    await lockedHolderInTurn();
    const refused = await lockedHolderInTurn();

    // Past midnight UTC and past each lock, the refused sequence goes on.
    vi.setSystemTime(new Date("2026-11-25T00:00:01.000Z"));
    expect((await signIn(refused.email, wrongPassword)).status).toBe(401);
    vi.setSystemTime(new Date("2026-11-25T00:30:00.000Z"));
    expect((await signIn(refused.email, wrongPassword)).status).toBe(401);
    const newSequence = await lockedHolderInTurn();

    expect(await warnedEmails()).not.toContain(refused.email);
    expect((await warnedEmails()).at(-1)).toBe(newSequence.email);
    expect(await accountLockedOf(refused.userId)).toEqual([
      { count: 1 },
      { count: 1 },
      { count: 1 },
    ]);
  });
});
