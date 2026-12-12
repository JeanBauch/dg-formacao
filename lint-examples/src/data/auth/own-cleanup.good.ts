import { deleteExpiredRateLimitRows } from "./rate-limit-cleanup";
import { deleteUsersWithoutHolderProfile } from "@/data/auth";

export const counts = [
  deleteExpiredRateLimitRows(),
  deleteUsersWithoutHolderProfile(),
];
