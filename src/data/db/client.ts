import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/env";
import * as schema from "./schema";

// The only database client (skill data-layer). DATABASE_URL is the transaction
// pooler in hosted environments, which rejects prepared statements. There, the
// project's CA verifies the database's certificate, and Node its host name
// (B7.5); locally, without a CA, TLS is what the URL says.
export const db = drizzle({
  client: postgres(env.DATABASE_URL, {
    prepare: false,
    ssl: env.DATABASE_CA_CERT ? { ca: env.DATABASE_CA_CERT } : undefined,
  }),
  schema,
});
