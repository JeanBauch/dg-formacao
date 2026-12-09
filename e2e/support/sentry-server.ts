import { createServer, type Server } from "node:http";
import { envelopePath, itemsIn } from "../../src/test/sentry-envelope";

// An event as the browser's SDK sends it, of which the tests read a few fields.
export type SentEvent = {
  release?: string;
  environment?: string;
  message?: string;
  exception?: { values?: { type?: string; value?: string }[] };
  request?: { url?: string };
};

// Seam 5 (B4.4): a local server in place of the provider's, on the port of the
// DSN the build wrote in the page. It keeps each event the browser sends to
// its envelope endpoint, and the type of every other item it sends, which the
// browser sends none of: only an error is sent. It answers as a provider that
// took them, to the app's origin as to any other: the page is of another
// origin than this server.
export async function startFakeSentryServer(port: number) {
  const events: SentEvent[] = [];
  const otherItems: (string | undefined)[] = [];
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      if (request.method === "POST" && envelopePath.test(path)) {
        for (const item of itemsIn(Buffer.concat(chunks).toString("utf8"))) {
          if (item.type === "event") events.push(item.payload as SentEvent);
          else otherItems.push(item.type);
        }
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
    otherItems,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
