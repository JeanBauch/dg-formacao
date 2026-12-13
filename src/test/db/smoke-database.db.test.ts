import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { runScript } from "./setup";
import { connect, smokeDatabase } from "./test-database";

// The migrations in the repository: the SQL files in the drizzle folder, read
// apart from the journal the migrator follows, so a file it misses is caught.
const migrationFiles = readdirSync(
  resolve(import.meta.dirname, "../../../drizzle"),
).filter((name) => name.endsWith(".sql"));

test("the smoke test's database is the one the CI workflow gives the container", () => {
  expect(smokeDatabase.name).toBe("dg_formacao_smoke");
});

test("the smoke test's database is created from scratch, with the roles and every migration, whatever administrator URL the shell exports", async () => {
  const server = connect(smokeDatabase.serverUrl);
  try {
    await server`drop database if exists ${server(smokeDatabase.name)} with (force)`;
  } finally {
    await server.end();
  }

  await runScript(["scripts/smoke-database.mts"], {
    DATABASE_ADMIN_URL: "postgresql://nobody@db.example.invalid:5432/nothing",
  });

  const migrations = connect(smokeDatabase.migrationsUrl);
  const app = connect(smokeDatabase.appUrl);
  try {
    const [{ applied }] = await migrations<{ applied: number }[]>`
      select count(*)::int as applied from app.__drizzle_migrations`;
    expect(applied).toBe(migrationFiles.length);
    // Part 2 of the roles script ran: the application role reads the tables.
    expect(await app`select id from app.security_events`).toEqual([]);
  } finally {
    await migrations.end();
    await app.end();
  }
}, 60_000);
