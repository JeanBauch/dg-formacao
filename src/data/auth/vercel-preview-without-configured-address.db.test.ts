import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { auth, recordStaffInvite, sendInviteLink } from "@/data/auth";
import { staffInvite } from "@/domain/auth";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { fakeMailer } from "@/test/mailer";
import { signUp } from "@/test/sign-up";
import { staffUser } from "@/test/staff";

// A Vercel preview with its own fictitious addresses and no configured one,
// which only local and ci may leave out (A2.7): Better Auth then takes the
// origin of each request, as it does there outside a preview. It is read when
// the code under test loads, so it is set before the imports run, and
// restored after the file. APP_ENV stays ci, as the setup sets it.
vi.hoisted(() => {
  vi.stubEnv("BETTER_AUTH_URL", "");
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_BRANCH_URL", "dg-formacao-git-feat-x-equipe.vercel.app");
  vi.stubEnv("VERCEL_URL", "dg-formacao-a1b2c3d4e-equipe.vercel.app");
});

// Seam 1: the Better Auth HTTP handler, in the process, over the test database,
// with the e-mail going through the in-process adapter. The code under test
// connects as the application role; this file cleans up as the migrations
// role, which owns the tables and may delete audit rows.
const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events, app.audit_log cascade`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await owner.end();
});

test("a Vercel preview with no configured address answers a reset asked at another host, and sends its e-mail", async () => {
  const email = `titular-${randomUUID()}@example.com`;
  await signUp(email, "senha-de-teste-1");
  await fakeMailer.reset();
  const host = "localhost:3000";

  const response = await auth.handler(
    new Request(`http://${host}/api/auth/request-password-reset`, {
      method: "POST",
      headers: {
        host,
        "content-type": "application/json",
        "x-forwarded-for": nextTestIp(),
      },
      body: JSON.stringify({ email, redirectTo: "/redefinir-senha" }),
    }),
  );
  await fakeMailer.settled();

  expect(response.status).toBe(200);
  expect(fakeMailer.sent.map(({ to }) => to)).toEqual([email]);
});

test("a Vercel preview with no configured address sends the invite's e-mail", async () => {
  const admin = await staffUser("admin");
  const email = `convidada-${randomUUID()}@example.com`;
  const invite = staffInvite({
    name: "Ana Fictícia",
    email,
    roles: ["instructor"],
  });
  if (invite === null) throw new Error("The fictitious invite is invalid");
  const written = await recordStaffInvite(invite, admin.userId);
  if (written.status !== "written") throw new Error("The invite was refused");

  await sendInviteLink(email);
  await fakeMailer.settled();

  expect(fakeMailer.sent.map(({ to }) => to)).toContain(email);
});
