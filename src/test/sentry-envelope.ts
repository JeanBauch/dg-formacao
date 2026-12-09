// What the error reporting's SDK sends to its provider, as the fakes of the
// unit tests (seam 6) and of the E2E (seam 5) read it.

// The path of a project's envelope endpoint, where the SDK posts what it sends.
export const envelopePath = /^\/api\/\d+\/envelope\/$/;

// An item of an envelope: its type, as an event or a session, and its payload.
export type EnvelopeItem = { type: string | undefined; payload: unknown };

// The items of an envelope, as the SDK serializes it: a header line, then
// each item as a header line and a payload line.
export function itemsIn(body: string | Uint8Array) {
  const lines = (
    typeof body === "string" ? body : new TextDecoder().decode(body)
  ).split("\n");
  const items: EnvelopeItem[] = [];
  for (let line = 1; line + 1 < lines.length; line += 2) {
    const { type } = JSON.parse(lines[line]) as { type?: string };
    items.push({ type, payload: JSON.parse(lines[line + 1]) as unknown });
  }
  return items;
}

// The events of an envelope, as the type the caller reads them with.
export function eventsIn<Event>(body: string | Uint8Array) {
  return itemsIn(body)
    .filter(({ type }) => type === "event")
    .map(({ payload }) => payload as Event);
}
