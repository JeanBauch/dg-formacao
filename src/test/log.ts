import { expect } from "vitest";

// The records of the app's log among the lines a test read with
// `printedDuring`, each line read as JSON (B4.2). A line that is no record of
// the log, such as one Next.js or Better Auth's router printed, is skipped.
export function logRecordsIn(printed: string) {
  return printed.split("\n").flatMap((line) => {
    try {
      const record: unknown = JSON.parse(line);
      return typeof record === "object" && record !== null && "event" in record
        ? [record as Record<string, unknown>]
        : [];
    } catch {
      return [];
    }
  });
}

// A record of this event with these fields, each a value or a pattern its
// value matches, for `toContainEqual` on `logRecordsIn`.
export function logged(
  event: string,
  fields: Record<string, string | RegExp> = {},
): unknown {
  return expect.objectContaining({
    event,
    ...Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        key,
        value instanceof RegExp ? expect.stringMatching(value) : value,
      ]),
    ),
  });
}
