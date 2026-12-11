import { deleteUsersWithoutHolderProfile } from "@/data/auth";
import { deleteExpiredRateLimitRows as deleteRows } from "../../../data/auth";
import { purgeSecurityEvents } from "@/data/audit/index";
import * as auth from "@/data/auth";

export const cleanups = [
  deleteUsersWithoutHolderProfile,
  deleteRows,
  purgeSecurityEvents,
  auth,
];
