import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { testDatabase } from "./db/test-database";

const bootstrapScript = resolve(
  import.meta.dirname,
  "../../scripts/db-bootstrap-admin.mts",
);

// The environment of a run of the bootstrap, pointed at the test database as
// the application role, the credential it runs with (A4.20).
const bootstrapEnvironment = {
  APP_ENV: "ci",
  SIGNUP_ENABLED: "true",
  DATABASE_URL: testDatabase.appUrl,
  MAILER_ADAPTER: "file",
  VERCEL: "",
};

// What Vitest adds to the environment of the tests, which a run of the
// command by hand does not have.
function setByVitest(name: string) {
  return name === "NODE_ENV" || name === "TEST" || name.startsWith("VITEST");
}

// Runs the bootstrap command with these arguments, as the technician runs it,
// and resolves with its exit code and everything it printed.
export async function runBootstrap(
  args: string[],
  environment: Record<string, string> = {},
) {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !setByVitest(name)),
  ) as NodeJS.ProcessEnv;
  try {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      [bootstrapScript, ...args],
      { env: { ...inherited, ...bootstrapEnvironment, ...environment } },
    );
    return { exitCode: 0, printed: `${stdout}${stderr}` };
  } catch (error) {
    const { code, stdout, stderr } = error as {
      code?: unknown;
      stdout?: string;
      stderr?: string;
    };
    // The command ran and failed; any other error is the test's own.
    if (typeof code !== "number") throw error;
    return { exitCode: code, printed: `${stdout ?? ""}${stderr ?? ""}` };
  }
}
