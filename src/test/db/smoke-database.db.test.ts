import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { runScript } from "./setup";
import { connect, testDatabase } from "./test-database";

// The database the smoke test of the Docker image runs against (B3.10), by the
// name the CI workflow gives the container.
const smokeDatabaseName = "dg_formacao_smoke";

// The URL of a user of the test database, on the smoke test's database instead.
function onTheSmokeDatabase(url: string) {
  const smoke = new URL(url);
  smoke.pathname = `/${smokeDatabaseName}`;
  return smoke.toString();
}

// One entry per migration of the repository, as drizzle-kit records them.
function migrationsOfTheRepository() {
  const journal = JSON.parse(
    readFileSync(
      resolve(import.meta.dirname, "../../../drizzle/meta/_journal.json"),
      "utf8",
    ),
  ) as { entries: unknown[] };
  return journal.entries.length;
}

test("the smoke test's database is created from scratch, with the roles and every migration, whatever administrator URL the shell exports", async () => {
  const server = connect(testDatabase.serverUrl);
  try {
    await server`drop database if exists ${server(smokeDatabaseName)} with (force)`;
  } finally {
    await server.end();
  }

  await runScript(["scripts/smoke-database.mts"], {
    DATABASE_ADMIN_URL: "postgresql://nobody@db.example.invalid:5432/nothing",
  });

  const migrations = connect(onTheSmokeDatabase(testDatabase.migrationsUrl));
  const app = connect(onTheSmokeDatabase(testDatabase.appUrl));
  try {
    const [{ applied }] = await migrations<{ applied: number }[]>`
      select count(*)::int as applied from app.__drizzle_migrations`;
    expect(applied).toBe(migrationsOfTheRepository());
    // Part 2 of the roles script ran: the application role reads the tables.
    expect(await app`select id from app.security_events`).toEqual([]);
  } finally {
    await migrations.end();
    await app.end();
  }
}, 60_000);
