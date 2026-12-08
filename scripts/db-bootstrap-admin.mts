// The bootstrap of the first admin (A4.20, A4.21): the technician creates the
// first account of the staff, with the admin role, on their own machine.
//
//   pnpm db:bootstrap-admin --email <e-mail> --name <name>
//
// It reads the same variables as the app, and connects with the application
// role's credential. The pnpm script loads them from .env.local when that
// file exists; otherwise they are exported in the shell first. It never runs
// in a GitHub Actions workflow: the repository is public, and the e-mail, a
// workflow's input, would show in the run.
//
// It calls only the invite write, without the send, and has no HTTP route. It
// refuses, writing nothing, when an admin already exists or the e-mail
// already has an account. The person then finishes through "Esqueci minha
// senha", which sends them the link to set the password.
//
// It prints no e-mail nor name (RNF-OBS-01). It runs as a plain Node script,
// outside Next.js, and loads the app's source through the scripts' module
// hooks, with `server-only` as an empty module.
//
// Staging and production require the release, the commit Vercel built
// (VERCEL_GIT_COMMIT_SHA), which the technician's machine does not have. There,
// when it is absent or empty, the command takes the commit of its own
// checkout, as `git rev-parse HEAD` gives it: the bootstrap runs from a clone
// of the repository. When git gives none, the variable stays empty and the
// configuration names it as missing.
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { registerSourceHooks } from "./source-hooks.mts";

registerSourceHooks({ "server-only": "@/test/empty" });

// The commit of this checkout, or "" when git gives none: git is missing,
// the folder is no checkout, or git refuses it. The configuration then
// reports the variable as missing, as it does for any other.
function checkoutCommit() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: import.meta.dirname,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

const { hostedEnvironments } = await import("@/domain/config/env");
if (
  hostedEnvironments.includes(process.env.APP_ENV ?? "") &&
  !process.env.VERCEL_GIT_COMMIT_SHA
) {
  process.env.VERCEL_GIT_COMMIT_SHA = checkoutCommit();
}

// The app's own modules load from here on, through the hooks. The
// configuration loads first, outside the `try` below: an invalid one stops
// the command here, and its message, which names each invalid variable and
// never a value, reaches the technician whole.
await import("@/env");
const { loggable } = await import("@/infra/telemetry/logger");
const { signUpNameMaxLength, staffInvite } = await import("@/domain/auth");

// A refusal of the command, whose message is safe to print: it names what
// was refused and never a value.
class BootstrapRefusal extends Error {
  name = "BootstrapRefusal";
}

// The admin's invite of the person the arguments name, as the domain
// validates an invite with the admin role alone. A malformed command line is
// refused without its values, which hold the e-mail.
function firstAdminInviteOf(args: string[]) {
  let values: { email?: string; name?: string };
  try {
    ({ values } = parseArgs({
      args,
      options: { email: { type: "string" }, name: { type: "string" } },
    }));
  } catch {
    values = {};
  }
  const invite = staffInvite({ ...values, roles: ["admin"] });
  // Null for invalid arguments. The check of the role field also tells the
  // typecheck that this is the admin's invite.
  if (invite?.roleField !== "admin") {
    throw new BootstrapRefusal(
      `give --email with a valid e-mail and --name with a name of up to ${signUpNameMaxLength} characters.`,
    );
  }
  return invite;
}

// The bootstrap itself. The modules that connect to the database load only
// here, once the arguments are valid.
async function bootstrap(invite: ReturnType<typeof firstAdminInviteOf>) {
  const { bootstrapFirstAdmin } = await import("@/data/auth/staff-invite");
  const { db } = await import("@/data/db/client");
  try {
    const result = await bootstrapFirstAdmin(invite);
    if (result.status === "admin_exists") {
      throw new BootstrapRefusal("an admin already exists.");
    }
    if (result.status === "email_taken") {
      throw new BootstrapRefusal("the e-mail already has an account.");
    }
  } finally {
    await db.$client.end();
  }
}

try {
  await bootstrap(firstAdminInviteOf(process.argv.slice(2)));
  console.log(
    'Bootstrap done: the first admin\'s account is ready. They set the password through "Esqueci minha senha".',
  );
} catch (error) {
  console.error(
    error instanceof BootstrapRefusal
      ? `Bootstrap refused, nothing was written: ${error.message}`
      : `Bootstrap failed: ${loggable(error)}`,
  );
  process.exitCode = 1;
}
