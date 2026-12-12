import { purgeSecurityEvents } from "@/data/audit";
import { deleteUsersWithoutHolderProfile } from "@/data/auth";
import { sessionLabel } from "@/data/auth/session";

// A test imports the cleanups, but still not another module's internal file.
export const tested = [
  purgeSecurityEvents,
  deleteUsersWithoutHolderProfile,
  sessionLabel,
];
