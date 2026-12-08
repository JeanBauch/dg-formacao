import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { auth, recordStaffInvite, sendInviteLink } from "@/data/auth";
import { staffInvite } from "@/domain/auth";
import { connect, testDatabase } from "@/test/db/test-database";
import { nextTestIp } from "@/test/ip";
import { fakeMailer, linkOf } from "@/test/mailer";
import { signUp } from "@/test/sign-up";
import { staffUser } from "@/test/staff";

// The configuration of a Vercel preview of the staging, with fictitious
// addresses: the one the project's configuration gives Better Auth (B1.9),
// and the two Vercel gives the deployment, its Git branch's and its own. It is
// read when the code under test loads, so it is set before the imports run,
// and restored after the file. APP_ENV stays ci, as the setup sets it:
// staging's would ask for a database over TLS, which the test database is not.
const preview = vi.hoisted(() => {
  const addresses = {
    configured: "https://dg-formacao-git-main-equipe.vercel.app",
    branchHost: "dg-formacao-git-feat-x-equipe.vercel.app",
    deploymentHost: "dg-formacao-a1b2c3d4e-equipe.vercel.app",
  };
  vi.stubEnv("BETTER_AUTH_URL", addresses.configured);
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_BRANCH_URL", addresses.branchHost);
  vi.stubEnv("VERCEL_URL", addresses.deploymentHost);
  return addresses;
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

// A holder with an account, whose sign-up's confirmation is cleared.
async function holderEmail() {
  const email = `titular-${randomUUID()}@example.com`;
  await signUp(email, "senha-de-teste-1");
  await fakeMailer.reset();
  return email;
}

// The link of the password reset this e-mail asks for, by a request that
// reaches the app at this host, with these headers on top.
async function resetLinkAskedAt(
  email: string,
  host: string,
  headers: Record<string, string> = {},
) {
  const response = await auth.handler(
    new Request(`https://${host}/api/auth/request-password-reset`, {
      method: "POST",
      headers: {
        host,
        "content-type": "application/json",
        "x-forwarded-for": nextTestIp(),
        ...headers,
      },
      body: JSON.stringify({ email, redirectTo: "/redefinir-senha" }),
    }),
  );
  expect(response.status).toBe(200);
  await fakeMailer.settled();
  const [message] = fakeMailer.sent.filter(({ to }) => to === email);
  const link = new URL(linkOf(message));
  expect(link.pathname).toMatch(/^\/api\/auth\/reset-password\/[^/]+$/);
  return link;
}

describe("the base URL of a Vercel preview's links (B7.7)", () => {
  // Another project's address on Vercel is forged too: a wildcard such as
  // *.vercel.app would let it in.
  test.each(["site-forjado.example", "outro-projeto.vercel.app"])(
    "with the host forged as %s, the reset's link points to the project's configured address",
    async (forged) => {
      const email = await holderEmail();

      const link = await resetLinkAskedAt(email, forged);

      expect(link.origin).toBe(preview.configured);
    },
  );

  test.each([
    [preview.branchHost, "site-forjado.example"],
    [preview.deploymentHost, "outro-projeto.vercel.app"],
  ])(
    "reached at its own address %s, with the forwarded host forged as %s, the reset's link points to the address reached",
    async (own, forged) => {
      const email = await holderEmail();

      const link = await resetLinkAskedAt(email, own, {
        "x-forwarded-host": forged,
      });

      expect(link.origin).toBe(`https://${own}`);
    },
  );

  // The invite's link is asked for by the server, outside any request: it has
  // no address reached to take.
  test("the invite's link, sent by the server, points to the project's configured address", async () => {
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

    const [message] = fakeMailer.sent.filter(({ to }) => to === email);
    expect(new URL(linkOf(message)).origin).toBe(preview.configured);
  });
});

describe("a browser on a Vercel preview's own address", () => {
  // Better Auth checks the origin a browser sends with a sign-in against the
  // app's own. On a preview, the deployment's own addresses are the app's. The
  // browser still holds the cookies of the holder's sign-up.
  test.each([preview.branchHost, preview.deploymentHost])(
    "signs in at %s, the origin it sends being the address reached",
    async (own) => {
      const email = `titular-${randomUUID()}@example.com`;
      const { cookie } = await signUp(email, "senha-de-teste-1");

      const response = await auth.handler(
        new Request(`https://${own}/api/auth/sign-in/email`, {
          method: "POST",
          headers: {
            host: own,
            origin: `https://${own}`,
            cookie,
            "content-type": "application/json",
            "x-forwarded-for": nextTestIp(),
          },
          body: JSON.stringify({ email, password: "senha-de-teste-1" }),
        }),
      );

      expect(response.status).toBe(200);
    },
  );
});
