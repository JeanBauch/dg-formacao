# Schema changes

Read when a change edits `src/data/db/schema/` or needs a migration. Every migration is compatible with the code already in production: this is the **expand, then contract** rule.

## Steps

1. **Classify** the change before touching the schema:
   - *Expand* (old code keeps working): new table, new nullable column, new column with a default, new index, new enum value.
   - *Contract* (old code breaks): drop or rename a column or table, `NOT NULL` on an existing column, type change.

   A contract ships in its own later PR, once production code no longer reads the old shape. Renaming a column is therefore an expand PR (add the new column, backfill it, read and write the new one) followed by a contract PR (drop the old one).

   Done when you can name each change as expand or contract.
2. **Edit** the schema files. Done when `pnpm typecheck` passes.
3. **Generate** with the drizzle-kit generate script from `package.json`, giving a `verb-noun` name. Answer drizzle-kit's rename prompts deliberately: a rename answered as "create" becomes a drop plus an add. Done when one new SQL file exists and `drizzle-kit check` passes.
4. **Read** the generated SQL top to bottom. Done when every statement is one you intended, and no statement drops or rewrites data outside a contract PR.
5. **Backfill**, if needed, in a custom migration (`drizzle-kit generate --custom --name=<name>`). Write it to be idempotent, for example `UPDATE ... WHERE new_col IS NULL`. Done when running it twice leaves the same data.
6. **Apply** locally (the migrations, then part 2 of the roles script) and run the data-layer tests. Done when both pass on a database migrated from scratch.
7. **Record** in the ticket comment which migrations are expand and which are contract.

Applied migrations are immutable: a mistake is fixed with a new migration. CI migrates its service container from scratch, each PR's migrations go to staging, and production migrates in the deploy pipeline right after the backup. Migrations reach shared databases only through that pipeline.

## Database roles

The database has three roles: the app role (what the application connects as), the migrations role (what runs the migrations and part 2 below) and a read-only role (investigations by SQL, limited to the security log, the audit log and the record of runs, `job_runs`). The permissions come from a roles script, not from the schema, in two parts. Running the script again changes nothing.

- **Part 1**, with the administrator credential, before the migrations: creates the three roles with the passwords from the environment variables and gives the migrations role the right to create the schemas.
- **Part 2**, with the migrations role, **after every migration**: grants usage on the schemas, `GRANT`s on the tables that already exist (`ON ALL TABLES IN SCHEMA app`), sets the app role's default privileges (`ALTER DEFAULT PRIVILEGES`, which apply only to objects created later) and applies the per-table exceptions.

Part 2 runs after every migration because the default privileges give change and delete to every new table, and only part 2 takes that away from the audit log and the record of runs. A new table that needs an exception gets it in part 2, in the same PR.

The per-table exceptions so far:

- **The audit log is append-only:** the app role inserts and reads it, and never changes or deletes a row (`revoke update, delete`).
- **The record of runs is append-only, and the app does not read it back:** the daily job inserts one row per run, with no `returning`, so the app role keeps only the insert (`revoke select, update, delete`, and the app role is refused the truncate too). The read-only role has `SELECT` on the security log, the audit log and the record of runs.

Tests, in `src/data/db/roles.db.test.ts`: "the application role and the audit log (A1.12)" > "cannot change, delete or truncate an audit row"; "the application role and the record of runs (B4.12)" > "inserts a row" and "cannot read, change, delete or truncate a row"; "the read-only role (A1.3, A5.8, B4.12)" > "reads the %s table"; and, for the script run again, "the roles script (A1.11)" > "run again with the migrations, in the same order, changes nothing".

## Config facts

`drizzle.config.ts` is the source of truth. These settings have reasons the file cannot state:

- `schemaFilter: ['app']` keeps drizzle-kit away from Supabase's own schemas.
- `migrations: { schema: 'app' }` keeps the log of applied migrations in `app`. The backup copies only `app` (`pg_dump --schema=app`), so a restored database still knows which migrations ran.
- `dbCredentials.url` is `DATABASE_URL_DIRECT`: drizzle-kit needs a session, not the transaction pooler.

## Extensions

The first migration is custom. It creates the `app` and `extensions` schemas and runs `create extension if not exists pg_trgm with schema extensions`. On a plain Postgres (CI, local, or a restore target) the same file produces the same layout as on Supabase. Test: "install pg_trgm in the extensions schema" in `src/data/db/migrations.db.test.ts`.

### Unverified

No index uses the extension yet (the catalog arrives in R3). The search index is meant to use the schema-qualified operator class:

```ts
index('courses_search_text_trgm').using('gin', t.searchText.op('extensions.gin_trgm_ops'))
```

Search text is normalized in the app (`normalizeSearchText`), so queries need no `unaccent()` call.
