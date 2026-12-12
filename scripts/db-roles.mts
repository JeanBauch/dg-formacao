// The roles script (RNF-SEG-05): the database has three roles, the application
// role without DDL, the migrations role and a read-only role, and they are set
// up here, outside the migrations. The order is always part 1, the migrations,
// then part 2:
//
//   node scripts/db-roles.mts part-1   with the administrator credential
//   node scripts/db-roles.mts part-2   with the migrations role
//
// Passwords come from the environment, never from the repository. Each part
// validates its own variables when it starts (B7.8): an invalid one stops it
// before it connects, named in the message, never with its value.
import postgres from "postgres";
import { registerSourceHooks } from "./source-hooks.mts";

registerSourceHooks({});
const { parseScriptEnv } = await import("@/domain/config/script-env");

const roles = {
  app: "dg_app",
  migrations: "dg_migrations",
  readonly: "dg_readonly",
};

function connect(url: string) {
  return postgres(url, { max: 1, onnotice: () => {} });
}

// The attributes no role of this script has. Only a superuser can remove
// SUPERUSER, REPLICATION and BYPASSRLS, and the administrator of a hosted
// database is not one, so part 1 reports them instead of changing them.
const attributes = {
  rolsuper: "SUPERUSER",
  rolcreatedb: "CREATEDB",
  rolcreaterole: "CREATEROLE",
  rolreplication: "REPLICATION",
  rolbypassrls: "BYPASSRLS",
};

type ExistingRole = Record<keyof typeof attributes, boolean> & {
  memberOf: string[];
};

// What an existing role has beyond its login: an attribute, or membership in
// another role, whose privileges it would inherit.
function extras(existing: ExistingRole) {
  return [
    ...Object.entries(attributes)
      .filter(([column]) => existing[column as keyof typeof attributes])
      .map(([, attribute]) => attribute),
    ...existing.memberOf.map((parent) => `membership in ${parent}`),
  ];
}

// Part 1, as the administrator (DATABASE_ADMIN_URL), on the database that URL
// names: creates the three roles with their passwords and lets the migrations
// role create the schemas. A role that already exists keeps its name and gets
// the password from the environment again, so a second run changes nothing.
// It stops, changing nothing, when an existing role has more than its login.
async function part1() {
  const env = parseScriptEnv("roles part-1", process.env);
  const passwords = {
    [roles.app]: env.DATABASE_APP_PASSWORD,
    [roles.migrations]: env.DATABASE_MIGRATIONS_PASSWORD,
    [roles.readonly]: env.DATABASE_READONLY_PASSWORD,
  };
  const sql = connect(env.DATABASE_ADMIN_URL);
  try {
    await sql.begin(async (tx) => {
      for (const [role, password] of Object.entries(passwords)) {
        const [existing] = await tx<ExistingRole[]>`
          select rolsuper, rolcreatedb, rolcreaterole, rolreplication,
            rolbypassrls,
            array(
              select pg_get_userbyid(m.roleid)::text from pg_auth_members m
              where m.member = r.oid order by 1
            ) as "memberOf"
          from pg_roles r where rolname = ${role}`;
        const unexpected = existing ? extras(existing) : [];
        if (unexpected.length > 0) {
          throw new Error(
            `Part 1 stopped: the role ${role} already exists with ${unexpected.join(", ")}, which the roles script never grants. ` +
              "Remove them by hand, then run part 1 again.",
          );
        }
        // A role statement takes no bind parameters, so Postgres quotes the
        // password itself.
        const [{ literal }] = await tx<{ literal: string }[]>`
          select quote_literal(${password}::text) as literal`;
        const command = existing ? "alter" : "create";
        await tx.unsafe(
          `${command} role ${role} with login password ${literal}`,
        );
      }
      const [{ database }] = await tx<{ database: string }[]>`
        select quote_ident(current_database()) as database`;
      await tx.unsafe(
        `grant create on database ${database} to ${roles.migrations}`,
      );
    });
  } finally {
    await sql.end();
  }
}

// Part 2, as the migrations role (DATABASE_URL_DIRECT), after every migration.
// Default privileges apply only to tables created later, and they give the
// application role every row of each new table.
const part2Statements = [
  `grant usage on schema app to ${roles.app}, ${roles.readonly}`,
  `grant usage on schema extensions to ${roles.app}`,
  `grant select, insert, update, delete on all tables in schema app
    to ${roles.app}`,
  `alter default privileges in schema app
    grant select, insert, update, delete on tables to ${roles.app}`,
  // Per-table exceptions, which run after the grants above. The log of applied
  // migrations belongs to the migrations role alone.
  `revoke all on table app.__drizzle_migrations from ${roles.app}`,
  // The audit log is append-only: the application inserts and reads it, and
  // never changes or deletes a row (A1.12).
  `revoke update, delete on table app.audit_log from ${roles.app}`,
  // The record of runs is append-only too, and the application never reads
  // it back: the daily job inserts one row per run, with no returning, and
  // nothing else (B4.12).
  `revoke select, update, delete on table app.job_runs from ${roles.app}`,
  // The read-only role reads the security log, the audit log and the record
  // of runs, and nothing else (A1.3, A5.8, B4.12).
  `grant select on table app.security_events, app.audit_log, app.job_runs
    to ${roles.readonly}`,
];

async function part2() {
  const env = parseScriptEnv("roles part-2", process.env);
  const sql = connect(env.DATABASE_URL_DIRECT);
  try {
    await sql.begin(async (tx) => {
      for (const statement of part2Statements) await tx.unsafe(statement);
    });
  } finally {
    await sql.end();
  }
}

// A Map, so no name an object inherits (constructor, toString) passes for a part.
const parts = new Map([
  ["part-1", part1],
  ["part-2", part2],
]);
const part = parts.get(process.argv[2] ?? "");
if (!part) throw new Error("Usage: node scripts/db-roles.mts part-1|part-2");
await part();
