import { deleteUsersWithoutHolderProfile } from "@/data/auth";
import { deleteExpiredRateLimitRows as deleteRows } from "../../../data/auth";
import { purgeSecurityEvents } from "@/data/audit/index";
import { recordJobRun } from "@/data/audit";
import { measureDatabaseSize } from "../../../data/audit";
import * as auth from "@/data/auth";

export const cleanups = [
  deleteUsersWithoutHolderProfile,
  deleteRows,
  purgeSecurityEvents,
  recordJobRun,
  measureDatabaseSize,
  auth,
];
