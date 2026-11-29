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
import { currentUser } from "@/data/auth";
import { connect, testDatabase } from "@/test/db/test-database";
import { serveRequestWith, signedInHolder } from "@/test/request";
import { signedInStaff } from "@/test/staff";

// Seam 2: the user of the session, as the user's page (/conta) shows it, over
// the test database as the application role. Of Next.js, only `headers()` is
// swapped, by the helper of seam 2, which hands the cookie of a real session.
// This file cleans up as the migrations role, which owns the tables.
vi.mock("next/headers", () => import("@/test/request"));

const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events cascade`;
});

afterAll(async () => {
  await owner.end();
});

describe("the user of the session (currentUser)", () => {
  test("gives the holder their name, e-mail and whether it is confirmed", async () => {
    const holder = await signedInHolder();
    serveRequestWith(holder.cookie);

    expect(await currentUser()).toEqual({
      name: "Maria Fictícia",
      email: holder.email,
      emailVerified: false,
    });
  });

  test("gives another holder their own user, never the first one's", async () => {
    const first = await signedInHolder();
    const other = await signedInHolder();
    serveRequestWith(other.cookie);

    const user = await currentUser();

    expect(user).toMatchObject({ email: other.email });
    expect(user).not.toMatchObject({ email: first.email });
  });

  test("gives nothing to an anonymous request", async () => {
    serveRequestWith(null);

    expect(await currentUser()).toBeNull();
  });
});

// The user's page is a page of the app too: a staff session more than 12
// hours old signs in again before it opens (A4.9).
describe("the user of a staff session past its 12 hours (A4.9)", () => {
  // Only Date is faked: the database driver keeps its real timers.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T13:05:30.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("is reauth, never the user", async () => {
    const staff = await signedInStaff("instructor");
    vi.setSystemTime(new Date("2026-11-25T01:05:31.000Z"));
    serveRequestWith(staff.cookie);

    expect(await currentUser()).toBe("reauth");
  });
});
