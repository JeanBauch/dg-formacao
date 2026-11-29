// The bootstrap of the first admin (A4.20, A4.21): the technician creates the
// first account of the staff, with the admin role, on their own machine.
//
//   pnpm db:bootstrap-admin --email <e-mail> --name <nome>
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
import { parseArgs } from "node:util";
import { registerSourceHooks } from "./source-hooks.mts";

registerSourceHooks({ "server-only": "@/test/empty" });

// The app's own modules load from here on, through the hooks.
const { loggable } = await import("@/data/auth/loggable");
const { staffInvite } = await import("@/domain/auth");

// A refusal of the command, whose message is safe to print: it names what
// was refused and never a value.
class BootstrapRefusal extends Error {
  name = "BootstrapRefusal";
}

// The person the arguments name, validated as an invite of the admin role is.
// A malformed command line is refused without its values, which hold the
// e-mail.
function firstAdminOf(args: string[]) {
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
  if (invite === null) {
    throw new BootstrapRefusal(
      "give --email with a valid e-mail and --name with a name of up to 100 characters.",
    );
  }
  return { name: invite.name, email: invite.email };
}

// The bootstrap itself. The modules that connect to the database load only
// here, once the arguments are valid.
async function bootstrap(person: { name: string; email: string }) {
  const { bootstrapFirstAdmin } = await import("@/data/auth/staff-invite");
  const { db } = await import("@/data/db/client");
  try {
    const result = await bootstrapFirstAdmin(person);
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
  await bootstrap(firstAdminOf(process.argv.slice(2)));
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
