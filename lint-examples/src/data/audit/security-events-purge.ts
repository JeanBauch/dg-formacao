import { securityEvents } from "@/data/db/schema";

// The purge of the security log (A5.7), the one file of the audit module that
// deletes its old rows.
export const purged = securityEvents.name;
export const purge = `delete from app.security_events where first_at < $1`;
