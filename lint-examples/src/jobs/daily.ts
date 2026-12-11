import { purgeSecurityEvents } from "@/data/audit";
import {
  deleteExpiredRateLimitRows,
  deleteUsersWithoutHolderProfile,
} from "@/data/auth";

// The jobs layer imports the cleanups through their modules' interfaces.
export function runDailyJob() {
  return [
    deleteUsersWithoutHolderProfile(),
    deleteExpiredRateLimitRows(),
    purgeSecurityEvents,
  ];
}
