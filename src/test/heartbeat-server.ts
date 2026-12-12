import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

// What the server received of a ping: its method and the path asked for.
export type HeartbeatRequest = { method: string; path: string };

// How the server answers a ping: it writes the response, or leaves it without
// one.
export type HeartbeatAnswer = (response: ServerResponse) => void;

// The heartbeat that took the ping.
export const pinged: HeartbeatAnswer = (response) => {
  response.writeHead(200, { "content-type": "text/plain" });
  response.end("OK");
};

// A refusal with this status.
export function refusedWith(status: number): HeartbeatAnswer {
  return (response) => {
    response.writeHead(status, { "content-type": "text/plain" });
    response.end("Refused");
  };
}

// A heartbeat that never answers.
export const silent: HeartbeatAnswer = () => {};

// Seam 6 (B4.12): a local HTTP server, in place of the heartbeat's, that keeps
// the method and the path of every ping it gets and answers each as a
// heartbeat that took it, unless the test answers otherwise.
export async function startHeartbeatServer() {
  const requests: HeartbeatRequest[] = [];
  let answer: HeartbeatAnswer = pinged;
  const server: Server = createServer((request, response) => {
    requests.push({ method: request.method ?? "", path: request.url ?? "" });
    request.resume();
    request.on("end", () => answer(response));
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    answerWith(next: HeartbeatAnswer) {
      answer = next;
    },
    // The client keeps its connections alive, which a close waits for.
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
