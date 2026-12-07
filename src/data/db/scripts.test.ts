// @vitest-environment node
import { execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, test, vi } from "vitest";
import { scriptVariableNames } from "@/domain/config/script-env";

// B7.8: each database script validates its own variables when it starts, and
// stops naming each invalid one, never its value, before it connects to
// anything. The scripts run as the technician runs them; none of these runs
// reaches a database. The seed and the bootstrap of the first admin validate
// the app's variables, as their own tests show.

// Paths from the repository's root, where Vitest runs.
const commands = {
  "roles part-1": ["scripts/db-roles.mts", "part-1"],
  "roles part-2": ["scripts/db-roles.mts", "part-2"],
  migrations: ["node_modules/drizzle-kit/bin.cjs", "migrate"],
};

// A dotenv file that does not exist: drizzle-kit loads the one this variable
// names, in place of the repository's .env, which may hold a real URL.
const noDotenvFile = join(tmpdir(), "dg-formacao-no-dotenv", "absent");

// Runs the script with these variables and none of the scripts' others, as
// the shell of whoever runs it might have, and resolves with what it printed.
async function runFailing(
  script: keyof typeof commands,
  variables: Record<string, string>,
) {
  const env = { ...process.env };
  for (const name of scriptVariableNames) delete env[name];
  try {
    await promisify(execFile)(process.execPath, commands[script], {
      env: { ...env, DOTENV_CONFIG_PATH: noDotenvFile, ...variables },
    });
  } catch (error) {
    const { code, stdout, stderr } = error as {
      code?: unknown;
      stdout?: string;
      stderr?: string;
    };
    expect(code).not.toBe(0);
    return `${stdout ?? ""}${stderr ?? ""}`;
  }
  throw new Error(`expected ${script} to fail`);
}

describe("part 1 of the roles script", () => {
  test("without its variables, fails naming each of them", async () => {
    const printed = await runFailing("roles part-1", {});

    for (const name of [
      "DATABASE_ADMIN_URL",
      "DATABASE_APP_PASSWORD",
      "DATABASE_MIGRATIONS_PASSWORD",
      "DATABASE_READONLY_PASSWORD",
    ]) {
      expect(printed).toContain(name);
    }
  });

  test("with an empty password, fails naming it, with no value printed", async () => {
    const printed = await runFailing("roles part-1", {
      DATABASE_ADMIN_URL:
        "postgresql://fake_admin:fake_admin_pass@localhost:5432/fake_db",
      DATABASE_APP_PASSWORD: "fake-app-pass",
      DATABASE_MIGRATIONS_PASSWORD: "",
      DATABASE_READONLY_PASSWORD: "fake-readonly-pass",
    });

    expect(printed).toContain("DATABASE_MIGRATIONS_PASSWORD");
    expect(printed).not.toContain("fake_admin_pass");
    expect(printed).not.toContain("fake-app-pass");
    expect(printed).not.toContain("fake-readonly-pass");
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the migrations", () => {
  // drizzle-kit loads a dotenv file by itself when it starts: the repository's
  // .env, or the one DOTENV_CONFIG_PATH names. One that held the migrations
  // role's URL would send these runs to that database.
  test("read no dotenv file, which drizzle-kit loads by itself", async () => {
    const directory = await mkdtemp(join(tmpdir(), "dg-dotenv-"));
    const dotenvFile = join(directory, "dotenv");
    await writeFile(
      dotenvFile,
      "DATABASE_URL_DIRECT=postgresql://fake_migrations:fake_pass@127.0.0.1:1/fake_db\n",
    );
    vi.stubEnv("DOTENV_CONFIG_PATH", dotenvFile);

    expect(await runFailing("migrations", {})).toContain(
      "Invalid configuration of migrations",
    );
  }, 30_000);
});

describe.each(["roles part-2", "migrations"] as const)("%s", (script) => {
  test("without DATABASE_URL_DIRECT, fails naming it", async () => {
    expect(await runFailing(script, {})).toContain("DATABASE_URL_DIRECT");
  });

  test("with a DATABASE_URL_DIRECT that is not a Postgres URL, fails naming it, with no value printed", async () => {
    const printed = await runFailing(script, {
      DATABASE_URL_DIRECT: "https://fake_migrations:fake_pass@localhost",
    });

    expect(printed).toContain("DATABASE_URL_DIRECT");
    expect(printed).not.toContain("fake_pass");
  });
});
