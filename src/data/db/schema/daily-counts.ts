import { date, integer, primaryKey, text } from "drizzle-orm/pg-core";
import { app } from "./app";

// What the app counts by UTC day, each under its name: the lock warnings the
// day's budget allows (NF-B3, B7.3), and the marks that let a telemetry event
// go once a day (B4.8). The count lives in the database, never in memory, as
// each serverless instance has its own memory.
export const dailyCounts = app.table(
  "daily_counts",
  {
    name: text("name").notNull(),
    // The UTC day, as in 2026-11-24.
    day: date("day", { mode: "string" }).notNull(),
    count: integer("count").notNull(),
  },
  (table) => [primaryKey({ columns: [table.name, table.day] })],
);
