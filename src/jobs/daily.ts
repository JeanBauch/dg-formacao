import "server-only";
import {
  measureDatabaseSize,
  purgeSecurityEvents,
  recordJobRun,
} from "@/data/audit";
import {
  deleteExpiredRateLimitRows,
  deleteUsersWithoutHolderProfile,
} from "@/data/auth";
import type { DailyJobStep } from "@/domain/audit";
import { dailyJobHeartbeat } from "@/infra/heartbeat";
import { telemetry } from "@/infra/telemetry";

// How many rows each cleanup of the daily job deleted: counts, never personal
// data.
export type DailyJobCounts = {
  usersWithoutHolderProfile: number;
  expiredRateLimitRows: number;
  securityEvents: number;
};

// The daily job (B4.11, B4.12): the three cleanups of spec A, in its order,
// the accounts without the holder's profile (A2.14), the expired counters of
// the rate limit (A2.21) and the purge of the security log (A5.7), then the
// measure of the database's size (B5.4). Each step runs even when one before
// it failed; a failed step goes to the error reporting under its own event.
// The run is then recorded in the record of runs, and only when every step
// went well does the job ping the heartbeat: without the ping, the monitor
// alerts after its period and grace.
//
// Resolves with the counts when every step went well, and with null when one
// failed. A failed record rejects, with no ping. A failed ping goes to the
// error reporting and changes nothing else: the cleanups went well. Only the
// job's route calls it, once it has authenticated the caller.
export async function runDailyJob(): Promise<DailyJobCounts | null> {
  const startedAt = new Date();
  const failedSteps: DailyJobStep[] = [];

  // A step's result, or null when it failed. The failure is not rethrown: the
  // failed query's error carries the values it sent, the accounts' ids among
  // them, and the telemetry takes only its name and code.
  async function step(name: DailyJobStep, run: () => Promise<number>) {
    try {
      return await run();
    } catch (error) {
      telemetry.error(`daily-job-${name}-failed`, error);
      failedSteps.push(name);
      return null;
    }
  }

  const usersWithoutHolderProfile = await step(
    "users-without-holder-profile",
    deleteUsersWithoutHolderProfile,
  );
  const expiredRateLimitRows = await step(
    "expired-rate-limit-rows",
    deleteExpiredRateLimitRows,
  );
  const securityEvents = await step("security-events", purgeSecurityEvents);
  const databaseSizeBytes = await step("database-size", measureDatabaseSize);

  await recordJobRun({
    job: "daily",
    startedAt,
    finishedAt: new Date(),
    status: failedSteps.length === 0 ? "succeeded" : "failed",
    details: {
      usersWithoutHolderProfile,
      expiredRateLimitRows,
      securityEvents,
      databaseSizeBytes,
      failedSteps,
    },
  });

  if (
    usersWithoutHolderProfile === null ||
    expiredRateLimitRows === null ||
    securityEvents === null ||
    databaseSizeBytes === null
  ) {
    return null;
  }

  try {
    await dailyJobHeartbeat.ping();
  } catch (error) {
    telemetry.error("daily-job-heartbeat-failed", error);
  }
  return { usersWithoutHolderProfile, expiredRateLimitRows, securityEvents };
}
