import {
  createServer,
  type IncomingHttpHeaders,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

// What the server received of a send: the path asked for, the headers and the
// body read as JSON.
export type ResendRequest = {
  path: string;
  headers: IncomingHttpHeaders;
  body: unknown;
};

// How the server answers a send: it writes the response, or leaves it without
// one.
export type ResendAnswer = (response: ServerResponse) => void;

function answerJson(status: number, body: unknown): ResendAnswer {
  return (response) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  };
}

// The provider that took the e-mail, with an id made up.
export const accepted = answerJson(200, { id: "fictitious" });

// The provider's refusal, as it documents it: the status, the error's name and
// a message, here one that names a recipient, as a provider's can.
export function refused(status: number, name: string) {
  return answerJson(status, {
    statusCode: status,
    name,
    message: "Refused the e-mail to destinataria@example.com",
  });
}

// An answer that is not the provider's documented JSON, as a proxy's.
export function text(status: number, body: string): ResendAnswer {
  return (response) => {
    response.writeHead(status, { "content-type": "text/html" });
    response.end(body);
  };
}

// A provider that never answers.
export const silent: ResendAnswer = () => {};

// A provider whose answer has this status and a body that begins and never
// ends.
export function withEndlessBody(status: number): ResendAnswer {
  return (response) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.write('{"name":"daily_quota_exceeded"');
  };
}

// A provider whose connection breaks in the middle of the answer's body.
export function withBrokenBody(status: number): ResendAnswer {
  return (response) => {
    response.writeHead(status, {
      "content-type": "application/json",
      "content-length": "1000",
    });
    response.write('{"name":"daily_quota_exceeded"', () => response.destroy());
  };
}

// Seam 6 (B4.8): a local HTTP server, in place of Resend's, that keeps every
// send it gets and answers each as a provider that took it, unless the test
// answers otherwise.
export async function startResendServer() {
  const requests: ResendRequest[] = [];
  let answer: ResendAnswer = accepted;
  let droppedAnswers = 0;
  const server: Server = createServer((request, response) => {
    // A connection that closes before its answer ended was dropped by the
    // client.
    response.on("close", () => {
      if (!response.writableFinished) droppedAnswers += 1;
    });
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      requests.push({
        path: request.url ?? "",
        headers: request.headers,
        body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown,
      });
      answer(response);
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    // How many answers the client dropped before their end.
    get droppedAnswers() {
      return droppedAnswers;
    },
    answerWith(next: ResendAnswer) {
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
