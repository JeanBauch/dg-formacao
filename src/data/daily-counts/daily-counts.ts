import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/data/db/client";
import { dailyCounts } from "@/data/db/schema";
import { telemetry } from "@/infra/telemetry";

// The UTC day of an instant, as in 2026-11-24.
function utcDay(at: Date) {
  return at.toISOString().slice(0, 10);
}

// Adds one to the count of this name in the UTC day of this instant, and
// returns the count it reached. One statement adds and returns, so counts
// that arrive at the same time, from any instance, each get a number of their
// own. A new day starts from 1.
export async function countInDay(name: string, at: Date) {
  const [counted] = await db
    .insert(dailyCounts)
    .values({ name, day: utcDay(at), count: 1 })
    .onConflictDoUpdate({
      target: [dailyCounts.name, dailyCounts.day],
      set: { count: sql`${dailyCounts.count} + 1` },
    })
    .returning({ count: dailyCounts.count });
  return counted.count;
}

// Warns the team of this event through the telemetry at most once in the UTC
// day of this instant, however many times and instances call it: the day's
// mark of the event, counted in the database, lets only the call that gets 1
// back warn (B7.3, B4.8). The warning carries the day alone.
export async function warnOnceInDay(event: string, at: Date) {
  if ((await countInDay(`telemetry-mark:${event}`, at)) === 1) {
    telemetry.warn(event, { day: utcDay(at) });
  }
}
