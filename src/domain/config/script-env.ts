import { z } from "zod";
import { parseConfiguration } from "./env";

// The variables of the database scripts that the app does not read (B7.8).
// The seed and the bootstrap of the first admin read the app's own, which
// env.ts validates when they load it.
const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });
const password = z.string().min(1, "must not be empty");

// The migrations role's session connection (never the transaction pooler).
const migrationsRole = z.object({ DATABASE_URL_DIRECT: postgresUrl });

const scriptSchemas = {
  // As the administrator, on the database the URL names; the passwords are
  // the three roles' own.
  "roles part-1": z.object({
    DATABASE_ADMIN_URL: postgresUrl,
    DATABASE_APP_PASSWORD: password,
    DATABASE_MIGRATIONS_PASSWORD: password,
    DATABASE_READONLY_PASSWORD: password,
  }),
  "roles part-2": migrationsRole,
  migrations: migrationsRole,
};

export type DatabaseScript = keyof typeof scriptSchemas;

// The names the inventory (.env.example) must list in the scripts' section.
export const scriptVariableNames = [
  ...new Set(
    Object.values(scriptSchemas).flatMap((schema) => Object.keys(schema.shape)),
  ),
];

// drizzle-kit loads its configuration for every command. Those that never
// connect need no database; the others, the migrations first, validate the
// migrations role's URL when they start. `args` are drizzle-kit's arguments;
// the command is the first of them that names one of its commands (0.31), as
// an option and its value may come before it. With no command found, it
// connects: the URL is checked.
const offlineDrizzleKitCommands = ["generate", "check", "up", "export", "drop"];
const connectingDrizzleKitCommands = [
  "migrate",
  "push",
  "introspect",
  "pull",
  "studio",
];

export function drizzleKitConnects(args: readonly string[]) {
  const command = args.find(
    (arg) =>
      offlineDrizzleKitCommands.includes(arg) ||
      connectingDrizzleKitCommands.includes(arg),
  );
  return !offlineDrizzleKitCommands.includes(command ?? "");
}

// What the script reads, validated when it starts. An invalid variable stops
// it, named in the message, never with its value.
export function parseScriptEnv<Script extends DatabaseScript>(
  script: Script,
  source: Record<string, string | undefined>,
): ScriptEnv[Script] {
  // TypeScript does not narrow the schema indexed by a generic key, so the
  // output is named by the same key.
  return parseConfiguration(
    scriptSchemas[script],
    source,
    `Invalid configuration of ${script}:`,
  ) as ScriptEnv[Script];
}

type ScriptEnv = {
  [Script in DatabaseScript]: z.output<(typeof scriptSchemas)[Script]>;
};
