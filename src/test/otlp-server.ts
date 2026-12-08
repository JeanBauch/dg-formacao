import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";

// What the OTLP server received: the path asked for, the headers and the body
// read as JSON.
export type OtlpRequest = {
  path: string;
  headers: IncomingHttpHeaders;
  body: unknown;
};

// How the server answers a request, by the path asked for: with this HTTP
// status, once it resolves.
export type OtlpAnswer = (path: string) => number | Promise<number>;

// Seam 6: a local OTLP/HTTP server, in place of the provider's, that keeps
// every request it gets and answers each as a provider that took it, unless
// the test answers otherwise, as a provider that refuses or does not answer.
export async function startOtlpServer() {
  const requests: OtlpRequest[] = [];
  let answer: OtlpAnswer = () => 200;
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const path = request.url ?? "";
      requests.push({
        path,
        headers: request.headers,
        body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown,
      });
      void Promise.resolve(answer(path)).then((status) => {
        // A test that ended has closed the connection.
        if (response.destroyed) return;
        response.writeHead(status, { "content-type": "application/json" });
        response.end("{}");
      });
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    answerWith: (next: OtlpAnswer) => {
      answer = next;
    },
    // The exporter keeps its connections alive, which a close waits for.
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
