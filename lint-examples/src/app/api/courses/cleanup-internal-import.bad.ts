import { deleteUsersWithoutHolderProfile } from "@/data/auth/users-without-holder-profile";
import { deleteExpiredRateLimitRows } from "../../../data/auth/rate-limit-cleanup";
import { purge } from "@/data/audit/security-events-purge";
import { recordJobRun } from "@/data/audit/job-runs";

export const cleanups = [
  deleteUsersWithoutHolderProfile,
  deleteExpiredRateLimitRows,
  purge,
  recordJobRun,
];
