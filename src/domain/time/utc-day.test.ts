import { describe, expect, test } from "vitest";
import { utcDay } from "@/domain/time";

// The day the security log's daily cap and the lock warnings' daily budget
// count in (A5.14, NF-B3): one day for both, which starts at midnight UTC.
describe("the UTC day of an instant", () => {
  test.each([
    ["2026-11-24T00:00:00.000Z", "2026-11-24"],
    ["2026-11-24T23:59:59.999Z", "2026-11-24"],
    ["2026-11-25T00:00:00.000Z", "2026-11-25"],
    // 21:30 in Brasília is already the next day in UTC.
    ["2026-11-24T21:30:00.000-03:00", "2026-11-25"],
  ])("of %s is %s", (instant, day) => {
    expect(utcDay(new Date(instant))).toBe(day);
  });
});
