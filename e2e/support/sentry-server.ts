import { createServer, type Server } from "node:http";

// An event as the browser's SDK sends it, of which the tests read a few fields.
export type SentEvent = {
  release?: string;
  environment?: string;
  message?: string;
  exception?: { values?: { type?: string; value?: string }[] };
  request?: { url?: string };
};

// The events of an envelope, as the SDK serializes it: a header line, then
// each item as a header line and a payload line.
function eventsIn(body: string) {
  const lines = body.split("\n");
  const events: SentEvent[] = [];
  for (let line = 1; line + 1 < lines.length; line += 2) {
    const { type } = JSON.parse(lines[line]) as { type?: string };
    if (type === "event") events.push(JSON.parse(lines[line + 1]) as SentEvent);
  }
  return events;
}

// Seam 5 (B4.4): a local server in place of the provider's, on the port of the
// DSN the build wrote in the page. It keeps each event the browser sends to
// its envelope endpoint, and answers as a provider that took it, to the app's
// origin as to any other: the page is of another origin than this server.
export async function startFakeSentryServer(port: number) {
  const events: SentEvent[] = [];
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      if (request.method === "POST" && /^\/api\/\d+\/envelope\/$/.test(path)) {
        events.push(...eventsIn(Buffer.concat(chunks).toString("utf8")));
      }
      response.writeHead(200, {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "content-type": "application/json",
      });
      response.end("{}");
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "localhost", () => resolve());
  });
  return {
    events,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
