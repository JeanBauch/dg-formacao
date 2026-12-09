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
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { staffUser } from "@/test/staff";

// The cap of this file is 1 new row a day, so the second failed sign-in of the
// day reaches the overflow, and the DSN is a fictitious one, whose address the
// fake transport takes the place of. The configuration is read when the code
// under test loads, so both are set before the imports run, and restored after
// the file.
vi.hoisted(() => {
  vi.stubEnv("SECURITY_EVENTS_DAILY_CAP", "1");
  vi.stubEnv("SENTRY_DSN", "http://chaveficticia@localhost:9/1");
});

// Seam 6 (B4.6): the Better Auth HTTP handler, in the process, over the test
// database, with the application's own telemetry and its error reporting, the
// real SDK with a fake transport in place of the provider's. The code under
// test connects as the application role; this file cleans up as the
// migrations role, which owns the tables.
const owner = connect(testDatabase.migrationsUrl);

// Every attempt happens on a known UTC day. Only Date is faked: the database
// driver keeps its real timers.
const instant = new Date("2026-12-08T13:05:30.000Z");

let fake: ReturnType<typeof createFakeSentryTransport>;
let reporting: ReturnType<typeof startErrorReporting>;

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events, app.daily_counts cascade`;
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(instant);
  fake = createFakeSentryTransport();
  reporting = startErrorReporting(fake.transport);
});

afterEach(async () => {
  vi.useRealTimers();
  await reporting.shutdown();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await owner.end();
});

// A sign-in with a wrong password, from its own IP range.
function failedSignIn(email: string, ip: string) {
  return auth.handler(
    new Request(`${testBaseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: testBaseUrl,
        "x-forwarded-for": ip,
      },
      body: JSON.stringify({ email, password: "senha-errada-da-equipe" }),
    }),
  );
}

describe("the warning of the security log's daily cap (B4.6)", () => {
  test("reaches Sentry once the day, as a warning with the day, without the IPs or the account", async () => {
    const staff = await staffUser("admin");
    const ips = [nextTestIp(), nextTestIp(), nextTestIp()];

    for (const ip of ips) {
      expect((await failedSignIn(staff.email, ip)).status).toBe(401);
    }
    await reporting.shutdown();

    const warnings = fake.events.filter(
      (event) => event.message === "security-log-daily-cap-reached",
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({
      level: "warning",
      tags: { day: "2026-12-08" },
    });
    expect(warnings[0].user).toBeUndefined();
    const sent = JSON.stringify(warnings);
    for (const value of [...ips, staff.userId, staff.email]) {
      expect(sent).not.toContain(value);
    }
  });
});
