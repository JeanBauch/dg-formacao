import "server-only";
import { purgeSecurityEvents } from "@/data/audit";
import {
  deleteExpiredRateLimitRows,
  deleteUsersWithoutHolderProfile,
} from "@/data/auth";

// How many rows each cleanup of the daily job deleted: counts, never personal
// data.
export type DailyJobCounts = {
  usersWithoutHolderProfile: number;
  expiredRateLimitRows: number;
  securityEvents: number;
};

// The daily job (B4.11): the three cleanups of spec A, one after the other, in
// its order: the accounts without the holder's profile (A2.14), the expired
// counters of the rate limit (A2.21) and the purge of the security log
// (A5.7). A cleanup that fails stops the run there, with its error: the ones
// after it do not run this time. Only the job's route calls it, once it has
// authenticated the caller.
export async function runDailyJob(): Promise<DailyJobCounts> {
  const usersWithoutHolderProfile = await deleteUsersWithoutHolderProfile();
  const expiredRateLimitRows = await deleteExpiredRateLimitRows();
  const securityEvents = await purgeSecurityEvents();
  return { usersWithoutHolderProfile, expiredRateLimitRows, securityEvents };
}
