import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { auth } from "@/data/auth";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { fakeMailer, linkOf } from "@/test/mailer";
import { signUp } from "@/test/sign-up";

// A Vercel preview whose own addresses are empty, as the configuration that
// Vercel's command line pulls for a build on the developer's machine leaves
// them, with a fictitious configured address. It is read when the code under
// test loads, so it is set before the imports run, and restored after the
// file. APP_ENV stays ci, as the setup sets it.
const configured = vi.hoisted(() => {
  const address = "https://dg-formacao-git-main-equipe.vercel.app";
  vi.stubEnv("BETTER_AUTH_URL", address);
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_BRANCH_URL", "");
  vi.stubEnv("VERCEL_URL", "");
  return address;
});

// Seam 1: the Better Auth HTTP handler, in the process, over the test database,
// with the e-mail going through the in-process adapter. The code under test
// connects as the application role; this file cleans up as the migrations
// role, which owns the tables.
const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events cascade`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await owner.end();
});

// With no own address to take, every link takes the configured one (B7.7).
test("a Vercel preview with no own address answers, and the reset's link points to the project's configured address", async () => {
  const email = `titular-${randomUUID()}@example.com`;
  await signUp(email, "senha-de-teste-1");
  await fakeMailer.reset();
  const host = "site-forjado.example";

  const response = await auth.handler(
    new Request(`https://${host}/api/auth/request-password-reset`, {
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
  const [message] = fakeMailer.sent.filter(({ to }) => to === email);
  expect(new URL(linkOf(message)).origin).toBe(configured);
});
