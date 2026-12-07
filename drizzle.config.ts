import { defineConfig } from "drizzle-kit";
import { parseScriptEnv } from "./src/domain/config/script-env";

// drizzle-kit loads this file for every command. Those that never connect,
// such as `generate`, need no database; the others, the migrations first,
// validate the migrations role's URL when they start (B7.8).
const offlineCommands = ["generate", "check", "up", "export"];
const connects = !offlineCommands.includes(process.argv[2] ?? "");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/data/db/schema/index.ts",
  out: "./drizzle",
  // Keeps drizzle-kit away from the schemas the host manages (Supabase's own).
  schemaFilter: ["app"],
  // The log of applied migrations lives in app: the backup copies only app, and
  // a restored database still knows which migrations ran (ADR-009, item 3).
  migrations: { schema: "app" },
  // The migrations role, over a session connection (never the transaction pooler).
  dbCredentials: {
    url: connects
      ? parseScriptEnv("migrations", process.env).DATABASE_URL_DIRECT
      : "",
  },
  strict: true,
});
