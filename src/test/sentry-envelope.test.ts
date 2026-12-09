import { expect, test } from "vitest";
import { eventsIn, itemsIn } from "./sentry-envelope";

// The fakes read every envelope the SDK sends, of which only the events are
// JSON the tests look into: an attachment is any bytes, of the length its
// header says, and an item may have no payload at all.
const envelope = [
  JSON.stringify({ sent_at: "2026-12-09T12:00:00.000Z" }),
  JSON.stringify({ type: "event" }),
  JSON.stringify({ message: "falha" }),
  JSON.stringify({ type: "attachment", length: 12 }),
  "não\né JSON",
  JSON.stringify({ type: "client_report" }),
  "",
  JSON.stringify({ type: "event" }),
  JSON.stringify({ message: "outra falha" }),
].join("\n");

test("an envelope's items are read by their type, whatever their payload", () => {
  for (const body of [envelope, new TextEncoder().encode(envelope)]) {
    expect(itemsIn(body).map(({ type }) => type)).toEqual([
      "event",
      "attachment",
      "client_report",
      "event",
    ]);
    expect(eventsIn(body)).toEqual([
      { message: "falha" },
      { message: "outra falha" },
    ]);
  }
});
