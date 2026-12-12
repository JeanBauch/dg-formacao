import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/data/db/client";
import { jobRuns } from "@/data/db/schema";
import type { JobRun } from "@/domain/audit";

// Records one run of the daily job in the record of runs (B4.12), in one
// insert at the end of the run, with no returning: the application role may
// only insert there. Only the daily job calls it.
export async function recordJobRun(run: JobRun) {
  await db.insert(jobRuns).values(run);
}

// The database's size in bytes, which the record of runs keeps for the
// capacity report (B5.4). Postgres gives it as a bigint, far below 2^53 for any
// database of the free plans.
export async function measureDatabaseSize() {
  const [{ bytes }] = await db.execute<{ bytes: string }>(
    sql`select pg_database_size(current_database()) as bytes`,
  );
  return Number(bytes);
}
