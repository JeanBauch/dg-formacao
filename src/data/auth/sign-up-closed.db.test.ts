import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { inviteStaff } from "@/actions/auth/invite-staff";
import { auth } from "@/data/auth";
import { testBaseUrl } from "@/test/base-url";
import { runBootstrap } from "@/test/bootstrap";
import { cookiesOf } from "@/test/cookies";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { fakeMailer, linkOf, resetTokenOf } from "@/test/mailer";
import { serveRequestWith } from "@/test/request";

// The public sign-up is closed in this file, as in production until DP-02,
// DP-04 and DP-11 are answered (A1.13). The configuration is read when the code
// under test loads, so it is set before the imports run, and restored after the
// file.
vi.hoisted(() => {
  vi.stubEnv("SIGNUP_ENABLED", "false");
});

// Seam 1: the Better Auth HTTP handler, in the process, over the test database.
// The invite's action, behind the staff gate, reads the request through the
// helper of seam 2, in place of `next/headers`. The code under test connects
// as the application role; this file reads the rows and cleans up as the
// migrations role, which owns the tables and may delete audit rows.
vi.mock("next/headers", () => import("@/test/request"));

const owner = connect(testDatabase.migrationsUrl);

beforeAll(async () => {
  await owner`truncate app."user", app.verification, app.rate_limit, app.security_events, app.audit_log cascade`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await owner.end();
});

const password = "senha-de-teste-1";

// The form of a valid sign-up by a fictitious holder.
function holder() {
  return {
    name: "Maria Fictícia",
    email: `titular-${randomUUID()}@example.com`,
    password,
    adultDeclaration: true,
    acceptance: true,
  };
}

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

async function users() {
  const [{ count }] = await owner<{ count: number }[]>`
    select count(*)::int as count from app."user"`;
  return count;
}

describe("with the public sign-up closed (A2.20)", () => {
  test("the sign-up route answers 404, and creates no account", async () => {
    const before = await users();

    const response = await post("/sign-up/email", holder());

    expect(response.status).toBe(404);
    expect(await users()).toBe(before);
  });

  test("a holder who has an account still signs in", async () => {
    // An account the server creates, as the invite and the bootstrap will:
    // the closed sign-up bars only the HTTP route.
    const form = holder();
    await auth.api.signUpEmail({ body: form });

    const response = await post("/sign-in/email", {
      email: form.email,
      password,
    });

    expect(response.status).toBe(200);
  });

  test("a holder who has an account still resets the password by the e-mail's link", async () => {
    const form = holder();
    await auth.api.signUpEmail({ body: form });
    await fakeMailer.reset();

    const requested = await post("/request-password-reset", {
      email: form.email,
      redirectTo: "/redefinir-senha",
    });
    const token = await resetTokenOf(linkOf(fakeMailer.sent[0]));
    const reset = await post("/reset-password", {
      token,
      newPassword: "senha-nova-de-teste-2",
    });

    expect(requested.status).toBe(200);
    expect(reset.status).toBe(200);
    expect(
      (
        await post("/sign-in/email", {
          email: form.email,
          password: "senha-nova-de-teste-2",
        })
      ).status,
    ).toBe(200);
  });

  // The whole staff's way in, none of it through the sign-up: the bootstrap
  // makes the first admin, who gives the acceptance and sets the password by
  // the e-mail's link (A4.15), signs in and invites. The command runs with the
  // sign-up closed too.
  test("the bootstrap still makes the first admin, who sets the password by the e-mail's link, signs in and invites", async () => {
    const admin = { email: "admin-cadastro-fechado@example.com" };
    const adminPassword = "senha-da-admin-cadastro-fechado";

    const bootstrapped = await runBootstrap(
      ["--email", admin.email, "--name", "Admin Fictícia"],
      { SIGNUP_ENABLED: "false" },
    );
    expect(bootstrapped.exitCode).toBe(0);
    await post("/request-password-reset", {
      email: admin.email,
      redirectTo: "/redefinir-senha",
    });
    await fakeMailer.settled();
    const token = await resetTokenOf(linkOf(fakeMailer.sent[0]));
    await post("/reset-password", {
      token,
      newPassword: adminPassword,
      adultDeclaration: true,
      acceptance: true,
    });
    const signIn = await post("/sign-in/email", {
      email: admin.email,
      password: adminPassword,
    });
    expect(signIn.status).toBe(200);
    await fakeMailer.reset();
    serveRequestWith(cookiesOf(signIn), { ip: nextTestIp() });
    const invited = holder().email;

    expect(
      await inviteStaff({
        name: "Ana Fictícia",
        email: invited,
        roles: ["instructor"],
      }),
    ).toEqual({ status: "invited" });
    await fakeMailer.settled();
    expect(fakeMailer.sent.map(({ to }) => to)).toEqual([invited]);
  }, 60_000);
});
