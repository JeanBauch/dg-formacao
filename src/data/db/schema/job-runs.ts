import { jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { v7 as uuidv7 } from "uuid";
import { jobRunStatuses } from "@/domain/audit";
import { app } from "./app";

// How a run ended, a closed enum of the database (B4.12).
export const jobRunStatus = app.enum("job_run_status", jobRunStatuses);

// The record of runs (registro de execuções, B4.12): one row per run of the
// daily job, inserted once, at the end of the run. Only the daily job writes
// it, and the application never reads it back: the roles script leaves the
// application role only the insert, and the read-only role reads it, for the
// capacity report (B5.4). About one row a day, so no index.
export const jobRuns = app.table("job_runs", {
  id: uuid("id")
    .primaryKey()
    .$defaultFn(() => uuidv7()),
  job: text("job").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
  status: jobRunStatus("status").notNull(),
  details: jsonb("details").notNull(),
});
