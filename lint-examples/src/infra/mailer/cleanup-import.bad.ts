import { deleteUsersWithoutHolderProfile } from "@/data/auth";
import { runDailyJob } from "@/jobs/daily";

// An infrastructure file that would wrap a cleanup or the job for a route.
export const wrapped = [deleteUsersWithoutHolderProfile, runDailyJob];
