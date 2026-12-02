import "server-only";
import { lt, sql } from "drizzle-orm";
import { db } from "@/data/db/client";
import { securityEvents } from "@/data/db/schema";
import { securityLogRetentionMonths } from "@/domain/audit";

// The purge of the security log (A5.7): deletes the rows whose first
// occurrence is older than the retention, in one statement whatever their
// number (NF-6), which the index on the time serves. Postgres counts the
// months back, on its own clock: a month back from the 31st that has no 31st
// lands on that month's last day, where JavaScript's Date would overflow into
// the next month. Returns how many rows it deleted.
//
// The daily job (spec B) calls it, never a request, so it reads no session.
export async function purgeSecurityEvents() {
  const { count } = await db
    .delete(securityEvents)
    .where(
      lt(
        securityEvents.firstAt,
        sql`now() - make_interval(months => ${securityLogRetentionMonths})`,
      ),
    );
  return count;
}
