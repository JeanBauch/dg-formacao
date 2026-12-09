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
// origin than this server. An envelope it cannot read counts as an item other
// than an event, so the test that sent it fails, and the server goes on.
export async function startFakeSentryServer(port: number) {
  const events: SentEvent[] = [];
  const otherItems: (string | undefined)[] = [];
  let receiving = 0;
  let lastReceived = Date.now();
  const server: Server = createServer((request, response) => {
    // A request counts until it has ended, or the browser dropped it.
    receiving += 1;
    request.once("close", () => {
      receiving -= 1;
      lastReceived = Date.now();
    });
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      if (request.method === "POST" && envelopePath.test(path)) {
        try {
          for (const item of itemsIn(Buffer.concat(chunks))) {
            if (item.type === "event") events.push(item.payload as SentEvent);
            else otherItems.push(item.type);
          }
        } catch {
          otherItems.push("unreadable envelope");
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
    // Resolves once nothing has arrived for this long, nor is arriving: what
    // a closed page sent on its way out has come by then.
    quiet: async (quietFor = 500) => {
      const asked = Date.now();
      while (
        receiving > 0 ||
        Date.now() - Math.max(lastReceived, asked) < quietFor
      ) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
