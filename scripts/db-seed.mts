// The seed (A1.8), for the local database and the CI one: it creates the
// fictitious accounts, a holder with the e-mail confirmed and the staff, which
// is an admin, an instructor and an account with both roles, each with its
// password set.
//
//   pnpm db:seed
//
// It reads the same variables as the app. The pnpm script loads them from
// .env.local when that file exists; a bare `node scripts/db-seed.mts` does not,
// so it needs the variables exported in the shell first. It refuses to run
// unless APP_ENV is local or ci and DATABASE_URL points at this machine.
//
// It has no way of writing of its own, and only reads the database directly.
// The holder signs up through Better Auth's HTTP handler, which runs the hook
// that writes the holder's profile and consents, and confirms the e-mail by
// opening the link of the message the fake mailer captured, as a person opens
// it. A staff account comes from the invite write alone, without the send, and
// then finishes the invite as the invited person does, over the same handler:
// it asks for a password reset, opens the captured link, gives the acceptance
// and sets the password. Each account's requests come from an IP of its own, so
// the rate limit counts them apart. It runs once or many times and ends in the
// same state.
//
// It runs as a plain Node script, outside Next.js, and loads the app's source
// through the scripts' module hooks (source-hooks.mts). Two modules stand for
// something else here:
//   - `server-only`, which Next.js enforces at build time, becomes empty;
//   - the mailer becomes the fake of the tests, which captures the messages in
//     the process: the server's adapters hold the send with `after()`, which
//     works only inside Next.js.
import { registerSourceHooks } from "./source-hooks.mts";

registerSourceHooks({
  "server-only": "@/test/empty",
  "@/infra/mailer": "@/test/mailer",
});

// Better Auth starts the links of its e-mails with this address, and the seed
// calls it by the same one.
const baseUrl = (process.env.BETTER_AUTH_URL ||= "http://localhost:3000");

// The app's own modules load from here on, through the hooks. Before the guard
// below, only the configuration and modules that connect to nothing load.
const { env } = await import("@/env");
const { hostedEnvironments } = await import("@/domain/config/env");
const { loggable } = await import("@/data/auth/loggable");

// A seed's own failure, whose message is safe to print: it names what failed
// and never a value, such as an e-mail, a password or a link (RNF-OBS-01).
class SeedFailure extends Error {
  name = "SeedFailure";
}

// The hosts of a database on this machine, as a URL names them: an IPv6
// address keeps its brackets. Any other name is refused, an alias included.
const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"];

// The fictitious accounts and their known passwords must never reach a hosted
// database (RNF-SEG-14). APP_ENV alone does not say where DATABASE_URL points,
// so the seed checks both. The refusal names the rule, never the URL.
function refuseAHostedDatabase() {
  if (hostedEnvironments.includes(env.APP_ENV)) {
    throw new SeedFailure(
      `The seed runs only with APP_ENV local or ci, not ${env.APP_ENV}.`,
    );
  }
  if (!loopbackHosts.includes(new URL(env.DATABASE_URL).hostname)) {
    throw new SeedFailure(
      "The seed runs only against a database on this machine: the host of DATABASE_URL must be localhost, 127.0.0.1 or ::1.",
    );
  }
}

// The seed itself. The modules that can connect to the database load only
// here, once the guard has let the seed run.
async function seedTheAccounts() {
  const { eq, ne } = await import("drizzle-orm");
  // The auth itself, not the module's public interface: that one also loads
  // the session gate, which reads the request headers of Next.js.
  const { auth } = await import("@/data/auth/auth");
  const { db } = await import("@/data/db/client");
  const { user } = await import("@/data/db/schema");
  const { fakeMailer, linkOf } = await import("@/test/mailer");
  const { seedAdmin, seedHolder, seedStaff } =
    await import("@/test/seed-accounts");
  const { rolesOf, staffInvite } = await import("@/domain/auth");
  const { bootstrapFirstAdmin, recordStaffInvite } =
    await import("@/data/auth/staff-invite");

  async function accountState(email: string) {
    const [found] = await db
      .select({ emailVerified: user.emailVerified })
      .from(user)
      .where(eq(user.email, email));
    if (!found) return "absent";
    return found.emailVerified ? "confirmed" : "unconfirmed";
  }

  // A POST to the Better Auth router, as a browser sends it, from the
  // account's own IP.
  async function post(
    { ip }: { ip: string },
    path: string,
    body: Record<string, unknown>,
  ) {
    const response = await auth.handler(
      new Request(`${baseUrl}/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: baseUrl,
          "x-forwarded-for": ip,
        },
        body: JSON.stringify(body),
      }),
    );
    if (!response.ok) {
      const { code } = (await response.json().catch(() => ({}))) as {
        code?: string;
      };
      throw new SeedFailure(
        `The request to ${path} answered ${response.status}${code ? ` (${code})` : ""}.`,
      );
    }
  }

  async function signUpHolder() {
    await post(seedHolder, "/sign-up/email", {
      name: seedHolder.name,
      email: seedHolder.email,
      password: seedHolder.password,
      adultDeclaration: true,
      acceptance: true,
    });
  }

  // The sign-up of an earlier run that stopped before the confirmation left
  // the holder there: the real route sends the link again.
  async function askForAnotherConfirmation() {
    await post(seedHolder, "/send-verification-email", {
      email: seedHolder.email,
    });
  }

  // Opens the link of the last e-mail the fake mailer captured for the
  // account, as a person opens it, and answers the address it leads to. The
  // answer of the request that sends it comes back with the send still pending
  // (A3.7), so the seed waits for the mailer to receive it first.
  async function openEmailedLink(
    { email, ip }: { email: string; ip: string },
    kind: "confirmation" | "password reset",
  ) {
    await fakeMailer.settled();
    const message = fakeMailer.sent.filter(({ to }) => to === email).at(-1);
    if (!message) {
      throw new SeedFailure(`No ${kind} e-mail was sent.`);
    }
    const response = await auth.handler(
      new Request(linkOf(message), { headers: { "x-forwarded-for": ip } }),
    );
    // A refused link leads on with the error's code in the `error`
    // parameter. The failure prints that code alone: the rest of the query can
    // carry values (RNF-OBS-01).
    const sentTo = new URL(response.headers.get("location") ?? "", baseUrl);
    const error = sentTo.searchParams.get("error");
    if (response.status !== 302 || error !== null) {
      throw new SeedFailure(
        `Opening the ${kind} link answered ${response.status}${error ? ` with the error ${error}` : ""}.`,
      );
    }
    return sentTo;
  }

  async function seedTheHolder() {
    const state = await accountState(seedHolder.email);
    if (state === "confirmed") return;
    if (state === "absent") await signUpHolder();
    else await askForAnotherConfirmation();
    await openEmailedLink(seedHolder, "confirmation");
    if ((await accountState(seedHolder.email)) !== "confirmed") {
      throw new SeedFailure("The holder's e-mail is not confirmed.");
    }
  }

  async function idOf(email: string) {
    const [found] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, email));
    return found?.id;
  }

  // Who invites: the seed's admin, once it exists. Before that, the database
  // may have an admin of its own, such as one the bootstrap made there, who
  // then invites the seed's.
  async function invitingAdminId() {
    const seedAdminId = await idOf(seedAdmin.email);
    if (seedAdminId) return seedAdminId;
    const staff = await db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(ne(user.role, "user"))
      .orderBy(user.id);
    return staff.find(({ role }) => rolesOf(role).includes("admin"))?.id;
  }

  // The invite write alone, without the send. With no admin to invite it, the
  // seed's admin is the first of the staff, which the first admin's write
  // makes.
  async function writeInvite(member: (typeof seedStaff)[number]) {
    const invite = staffInvite(member);
    if (invite === null) {
      throw new SeedFailure("A staff account of the seed is invalid.");
    }
    const { status } = await inviteWriteOf(invite);
    if (status !== "written" && status !== "bootstrapped") {
      throw new SeedFailure(`A staff invite was refused: ${status}.`);
    }
  }

  async function inviteWriteOf(
    invite: NonNullable<ReturnType<typeof staffInvite>>,
  ) {
    const actorId = await invitingAdminId();
    if (actorId) return recordStaffInvite(invite, actorId);
    if (invite.roleField === "admin") return bootstrapFirstAdmin(invite);
    throw new SeedFailure("The seed's admin comes before the other staff.");
  }

  // The way the invited person has to finish the invite (A4.15): they ask for
  // a password reset, open the e-mail's link and, with its token, give the
  // acceptance and set the password. Completing it also confirms the e-mail
  // (A3.13).
  async function finishInvite(member: (typeof seedStaff)[number]) {
    await post(member, "/request-password-reset", {
      email: member.email,
      redirectTo: "/redefinir-senha",
    });
    const page = await openEmailedLink(member, "password reset");
    await post(member, "/reset-password", {
      token: page.searchParams.get("token"),
      newPassword: member.password,
      adultDeclaration: true,
      acceptance: true,
    });
  }

  // A staff account an earlier run left invited and not finished is only
  // finished: its e-mail is confirmed once the password is set.
  async function seedStaffAccount(member: (typeof seedStaff)[number]) {
    const state = await accountState(member.email);
    if (state === "confirmed") return;
    if (state === "absent") await writeInvite(member);
    await finishInvite(member);
    if ((await accountState(member.email)) !== "confirmed") {
      throw new SeedFailure("A staff account's invite is not finished.");
    }
  }

  try {
    await seedTheHolder();
    for (const member of seedStaff) await seedStaffAccount(member);
  } finally {
    await db.$client.end();
  }
}

try {
  refuseAHostedDatabase();
  await seedTheAccounts();
  console.log("Seed done: the holder and the staff accounts are ready.");
} catch (error) {
  console.error(
    `Seed failed: ${error instanceof SeedFailure ? error.message : loggable(error)}`,
  );
  process.exitCode = 1;
}
