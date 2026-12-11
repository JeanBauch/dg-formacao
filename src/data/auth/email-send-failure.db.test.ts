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
import { createFakeSentryTransport } from "@/infra/telemetry/fake";
import { startErrorReporting } from "@/infra/telemetry/sentry";
import { testBaseUrl } from "@/test/base-url";
import { printedDuring } from "@/test/console";
import { logged, logRecordsIn } from "@/test/log";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { serveRequest } from "@/test/request-scope";
import { accepted, refused } from "@/test/resend-server";

// The local server in Resend's place, up before the application's mailer is
// made, and the DSN, a fictitious one whose address the fake transport takes
// the place of, set before the configuration is read.
const provider = await vi.hoisted(async () => {
  vi.stubEnv("SENTRY_DSN", "http://chaveficticia@localhost:9/1");
  const { startResendServer } = await import("@/test/resend-server");
  return startResendServer();
});

// Seam 6 (B4.8): the Better Auth HTTP handler, in the process, over the test
// database, with Resend's adapter pointed at the local server, and the
// application's own telemetry and its error reporting, the real SDK with a fake
// transport in place of the provider's. Of Next.js, only `after()` is swapped,
// by the stand-in that ends a served request once its tasks have ended.
vi.mock("@/infra/mailer", async () => {
  const { resendMailer } = await import("@/infra/mailer/resend");
  return {
    mailer: resendMailer({
      apiKey: "fake-resend-api-key",
      from: "nao-responda@dg-formacao.test",
      apiUrl: provider.url,
    }),
  };
});
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (await import("@/test/request-scope")).fakeAfter,
}));

// The code under test connects as the application role; this file cleans up as
// the migrations role, which owns the tables.
const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events cascade`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await provider.close();
  await owner.end();
});

// Each test starts with no event marked, on a known UTC day, and its own error
// reporting. Only Date is faked: the database driver keeps its real timers.
let fake: ReturnType<typeof createFakeSentryTransport>;
let reporting: ReturnType<typeof startErrorReporting>;

beforeEach(async () => {
  await owner`truncate app.daily_counts`;
  provider.answerWith(accepted);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T13:05:30.000Z"));
  fake = createFakeSentryTransport();
  reporting = startErrorReporting(fake.transport);
});

afterEach(async () => {
  vi.useRealTimers();
  await reporting.shutdown();
});

let signUps = 0;

// A sign-up by a fictitious holder, which sends one e-mail, the confirmation,
// served until the function would end, with everything printed meanwhile.
async function signUp() {
  signUps += 1;
  const email = `titular-cota-${signUps}@example.com`;
  let response: Response | undefined;
  const { printed } = await printedDuring(() =>
    serveRequest(async () => {
      response = await auth.handler(
        new Request(`${testBaseUrl}/api/auth/sign-up/email`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: testBaseUrl,
            "x-forwarded-for": nextTestIp(),
          },
          body: JSON.stringify({
            name: "Maria Fictícia",
            email,
            password: "senha-de-teste-1",
            adultDeclaration: true,
            acceptance: true,
          }),
        }),
      );
    }),
  );
  return { email, status: response!.status, printed };
}

// The e-mail records of the log.
function sendFailuresIn(printed: string) {
  return logRecordsIn(printed).filter(
    ({ event }) => event === "email-send-failed",
  );
}

// Every event that left for Sentry, by its name and its UTC day.
async function sentEvents() {
  await reporting.shutdown();
  return fake.events.map(({ tags }) => ({
    event: tags?.event,
    day: tags?.day,
  }));
}

describe("an e-mail the provider refuses at its daily quota (B4.8)", () => {
  test("leaves the sign-up as it is, and makes one log record and one event, a warning with the day alone, neither with the recipient", async () => {
    provider.answerWith(refused(429, "daily_quota_exceeded"));

    const { email, status, printed } = await signUp();

    expect(status).toBe(200);
    expect(provider.requests.at(-1)?.body).toMatchObject({ to: email });
    expect(sendFailuresIn(printed)).toEqual([
      logged("email-send-failed", {
        level: "error",
        email_kind: "verification",
        error: "ResendSendError (429)",
      }),
    ]);
    await reporting.shutdown();
    expect(fake.events).toMatchObject([
      {
        level: "warning",
        message: "email-daily-quota-reached",
        tags: { event: "email-daily-quota-reached", day: "2026-12-08" },
      },
    ]);
    for (const text of [printed, JSON.stringify(fake.events)]) {
      for (const personal of [email.split("@")[0], "destinataria", "Maria"]) {
        expect(text).not.toContain(personal);
      }
    }
  });
});

describe("the daily events of the e-mails that fail (B4.8)", () => {
  const today = "2026-12-08";

  test("two refusals at the daily quota on one UTC day make one event, and one of the next UTC day makes another", async () => {
    provider.answerWith(refused(429, "daily_quota_exceeded"));

    const first = await signUp();
    vi.setSystemTime(new Date("2026-12-08T23:59:59.000Z"));
    const second = await signUp();
    vi.setSystemTime(new Date("2026-12-09T00:00:01.000Z"));
    await signUp();

    // Each failure keeps its log record (A3.9).
    expect(sendFailuresIn(first.printed)).toHaveLength(1);
    expect(sendFailuresIn(second.printed)).toHaveLength(1);
    expect(await sentEvents()).toEqual([
      { event: "email-daily-quota-reached", day: "2026-12-08" },
      { event: "email-daily-quota-reached", day: "2026-12-09" },
    ]);
  });

  test("each limit of the provider makes its own event on the same day", async () => {
    for (const code of [
      "rate_limit_exceeded",
      "daily_quota_exceeded",
      "monthly_quota_exceeded",
      "rate_limit_exceeded",
    ]) {
      provider.answerWith(refused(429, code));
      await signUp();
    }

    expect(await sentEvents()).toEqual([
      { event: "email-rate-limit-reached", day: today },
      { event: "email-daily-quota-reached", day: today },
      { event: "email-monthly-quota-reached", day: today },
    ]);
  });

  test("the failures that are no 429 make one event together on a day, whatever their causes", async () => {
    provider.answerWith(refused(500, "application_error"));
    const broken = await signUp();
    provider.answerWith(refused(401, "invalid_api_key"));
    const refusedKey = await signUp();

    expect(sendFailuresIn(broken.printed)).toEqual([
      logged("email-send-failed", { error: "ResendSendError (500)" }),
    ]);
    expect(sendFailuresIn(refusedKey.printed)).toEqual([
      logged("email-send-failed", { error: "ResendSendError (401)" }),
    ]);
    expect(await sentEvents()).toEqual([
      { event: "email-send-unexpected-failure", day: today },
    ]);
  });

  test("one of them and a refusal at the daily quota make one event each", async () => {
    provider.answerWith(refused(401, "invalid_api_key"));
    await signUp();
    provider.answerWith(refused(429, "daily_quota_exceeded"));
    await signUp();

    expect(await sentEvents()).toEqual([
      { event: "email-send-unexpected-failure", day: today },
      { event: "email-daily-quota-reached", day: today },
    ]);
  });

  test("a 429 of a code the app does not know counts with the unexpected failures, and its text goes nowhere", async () => {
    provider.answerWith(refused(429, "weekly_quota_exceeded"));

    const { printed } = await signUp();

    const events = await sentEvents();
    expect(events).toEqual([
      { event: "email-send-unexpected-failure", day: today },
    ]);
    for (const text of [printed, JSON.stringify(fake.events)]) {
      expect(text).not.toContain("weekly_quota_exceeded");
    }
  });

  test("are marked and sent by the time the served request ends, when the server's function may freeze", async () => {
    provider.answerWith(refused(429, "daily_quota_exceeded"));

    await signUp();

    // Read before anything else waits.
    expect(fake.events).toHaveLength(1);
    expect(await owner`select name, count from app.daily_counts`).toEqual([
      { name: "telemetry-mark:email-daily-quota-reached", count: 1 },
    ]);
  });

  test("an e-mail the provider takes makes none", async () => {
    const { printed } = await signUp();

    expect(sendFailuresIn(printed)).toEqual([]);
    expect(await sentEvents()).toEqual([]);
  });
});

describe("when the day's mark of a failed e-mail fails too", () => {
  const unhandled: unknown[] = [];
  const keepUnhandled = (reason: unknown) => void unhandled.push(reason);

  // The application role loses its right to the daily counts while the test
  // runs, so the database refuses the mark.
  beforeEach(async () => {
    unhandled.length = 0;
    process.on("unhandledRejection", keepUnhandled);
    await owner`revoke insert, update on app.daily_counts from dg_app`;
  });

  afterEach(async () => {
    process.off("unhandledRejection", keepUnhandled);
    await owner`grant insert, update on app.daily_counts to dg_app`;
  });

  test("the sign-up answers the same, the failed send keeps its log record, and each failed mark is an event of its own", async () => {
    provider.answerWith(refused(429, "daily_quota_exceeded"));

    const first = await signUp();
    const second = await signUp();
    // Node tells of a rejection nobody handled once the current work is done.
    await new Promise((resolve) => setImmediate(resolve));

    for (const { email, status, printed } of [first, second]) {
      expect(status).toBe(200);
      expect(sendFailuresIn(printed)).toEqual([
        logged("email-send-failed", { error: "ResendSendError (429)" }),
      ]);
      expect(logRecordsIn(printed)).toContainEqual(
        logged("email-send-mark-failed", {
          level: "error",
          error: /^\w+ \(42501\)$/,
        }),
      );
      expect(printed).not.toContain(email);
    }
    expect((await sentEvents()).map(({ event }) => event)).toEqual([
      "email-send-mark-failed",
      "email-send-mark-failed",
    ]);
    expect(unhandled).toEqual([]);
  });
});
