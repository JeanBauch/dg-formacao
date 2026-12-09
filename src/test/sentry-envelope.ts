// What the error reporting's SDK sends to its provider, as the fakes of the
// unit tests (seam 6) and of the E2E (seam 5) read it.

// The path of a project's envelope endpoint, where the SDK posts what it sends.
export const envelopePath = /^\/api\/\d+\/envelope\/$/;

// An item of an envelope: its type, as an event or a session, and the payload
// of an event. Other items' payloads, such as an attachment's, may be any
// bytes, and the fakes read none of them.
export type EnvelopeItem = { type: string | undefined; payload?: unknown };

const newline = 0x0a;
const decoder = new TextDecoder();

// The items of an envelope, as the SDK serializes it: a header line, then
// each item as a header line and its payload. A payload whose header gives
// its length in bytes may hold line breaks; the others end at the line's end.
export function itemsIn(body: string | Uint8Array) {
  const bytes =
    typeof body === "string" ? new TextEncoder().encode(body) : body;
  let at = 0;
  // The bytes up to the next line break, or the end, and the break skipped.
  const next = (length?: number) => {
    const lineEnd = bytes.indexOf(newline, at);
    const end =
      length !== undefined
        ? at + length
        : lineEnd === -1
          ? bytes.length
          : lineEnd;
    const text = decoder.decode(bytes.subarray(at, end));
    at = end + 1;
    return text;
  };

  next();
  const items: EnvelopeItem[] = [];
  while (at < bytes.length) {
    const header = next();
    if (header.trim() === "") continue;
    const { type, length } = JSON.parse(header) as {
      type?: string;
      length?: number;
    };
    const payload = next(length);
    items.push(
      type === "event"
        ? { type, payload: JSON.parse(payload) as unknown }
        : { type },
    );
  }
  return items;
}

// The events of an envelope, as the type the caller reads them with.
export function eventsIn<Event>(body: string | Uint8Array) {
  return itemsIn(body)
    .filter(({ type }) => type === "event")
    .map(({ payload }) => payload as Event);
}
