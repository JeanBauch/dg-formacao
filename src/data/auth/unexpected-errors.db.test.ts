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
import { auth, requireStaff } from "@/data/auth";
import { createFakeSentryTransport } from "@/infra/telemetry/fake";
import { startErrorReporting } from "@/infra/telemetry/sentry";
import { testBaseUrl } from "@/test/base-url";
import { printedDuring } from "@/test/console";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { serveRequestWith, signedInHolder } from "@/test/request";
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
