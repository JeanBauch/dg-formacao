// @vitest-environment node
import { inspect } from "node:util";
import { describe, expect, test, type TestContext, vi } from "vitest";
import { fakeAfter, serveRequest } from "@/test/request-scope";
import {
  refused,
  type ResendAnswer,
  silent,
  startResendServer,
  text,
  withBrokenBody,
  withEndlessBody,
} from "@/test/resend-server";
import type { SendLimit } from "./index";
import { resendMailer } from "./resend";

// Seam 6 (B4.8): the adapter of Resend, pointed at a local server of the
// test's own, with a stand-in for Next.js's after(). No provider is reached.
vi.mock("next/server", () => ({ after: fakeAfter }));

const email = {
  to: "destinataria@example.com",
  subject: "Assunto",
  text: "Texto",
};

// The adapter pointed at this address, with a key and a sender made up.
function senderTo(apiUrl: string) {
  const mailer = resendMailer({
    apiKey: "fake-resend-api-key",
    from: "nao-responda@dg-formacao.test",
    apiUrl,
  });

  // The limit of each failed send, as its starter is told.
  const limits: (SendLimit | null)[] = [];

  // A send asked for in a request, which ends once the function would: how it
  // ended.
  async function send() {
    let outcome: Promise<PromiseSettledResult<void>[]> | undefined;
    await serveRequest(() => {
      outcome = Promise.allSettled([
        mailer.send(email, {
          onFailure: async (limit) => {
            limits.push(limit);
          },
        }),
      ]);
    });
    return (await outcome!)[0];
  }

  return { send, limits };
}

// A server of the test's own, and the adapter pointed at it. The test hands its
// own `onTestFinished`: Vitest's global one may register on another of the
// tests running at once, whose end would then close this server early.
async function startProvider({
  onTestFinished,
}: Pick<TestContext, "onTestFinished">) {
  const server = await startResendServer();
  onTestFinished(() => server.close());
  return { server, ...senderTo(server.url) };
}

test("a send asks the provider for the e-mail, with the key, the sender and the message", async ({
  onTestFinished,
}) => {
  const { server, send } = await startProvider({ onTestFinished });

  expect(await send()).toEqual({ status: "fulfilled", value: undefined });

  expect(server.requests).toEqual([
    {
      path: "/emails",
      headers: expect.objectContaining({
        authorization: "Bearer fake-resend-api-key",
      }) as unknown,
      body: {
        from: "nao-responda@dg-formacao.test",
        to: "destinataria@example.com",
        subject: "Assunto",
        text: "Texto",
      },
    },
  ]);
});

describe("a send the provider refuses (B4.8)", () => {
  test.for([
    ["daily_quota_exceeded", "daily_quota"],
    ["monthly_quota_exceeded", "monthly_quota"],
    ["rate_limit_exceeded", "rate_limit"],
  ])(
    "with a 429 of %s names the limit %s",
    async ([name, limit], { onTestFinished }) => {
      const { server, send, limits } = await startProvider({ onTestFinished });
      server.answerWith(refused(429, name));

      const outcome = await send();

      expect(outcome).toMatchObject({
        status: "rejected",
        reason: { name: "ResendSendError", code: "429" },
      });
      expect(limits).toEqual([limit]);
      expect(inspect(outcome)).not.toContain(email.to);
    },
  );

  test.for<[string, ResendAnswer]>([
    ["a 429 of a code it does not know", refused(429, "weekly_quota_exceeded")],
    ["a 429 of a name every object has", refused(429, "constructor")],
    ["a 429 whose body is no JSON", text(429, "<html>Too many</html>")],
    ["a 429 whose body is empty", text(429, "")],
    ["a 429 whose body breaks", withBrokenBody(429)],
    ["a 500", refused(500, "application_error")],
    // Only a 429's code counts (B4.8).
    ["a 401 that names a quota", refused(401, "daily_quota_exceeded")],
  ])("with %s names no limit", async ([, answer], { onTestFinished }) => {
    const { server, send, limits } = await startProvider({ onTestFinished });
    server.answerWith(answer);

    expect(await send()).toMatchObject({
      status: "rejected",
      reason: { name: "ResendSendError" },
    });
    expect(limits).toEqual([null]);
  });
});

describe("the body of the provider's answer (B4.8)", () => {
  test("is cancelled when the send is accepted: one that never ends neither fails nor holds the send, and its connection closes", async ({
    onTestFinished,
  }) => {
    const { server, send } = await startProvider({ onTestFinished });
    server.answerWith(withEndlessBody(200));

    expect(await send()).toEqual({ status: "fulfilled", value: undefined });

    await vi.waitFor(() => expect(server.droppedAnswers).toBe(1));
  });
});

// A connection that breaks at the moment its body is cancelled is a matter of
// instants no server can choose, so here the network itself is swapped.
test("an accepted send whose body cannot even be cancelled still ends well (B4.8)", async ({
  onTestFinished,
}) => {
  const { send } = await startProvider({ onTestFinished });
  vi.stubGlobal("fetch", async () => {
    const body = new ReadableStream({
      cancel: () => Promise.reject(new Error("The connection broke")),
    });
    return new Response(body, { status: 200 });
  });
  onTestFinished(() => void vi.unstubAllGlobals());

  expect(await send()).toEqual({ status: "fulfilled", value: undefined });
});

describe("the body of any other refusal (B4.8)", () => {
  test("is cancelled: one that never ends does not hold the send, and its connection closes", async ({
    onTestFinished,
  }) => {
    const { server, send } = await startProvider({ onTestFinished });
    server.answerWith(withEndlessBody(500));

    expect(await send()).toMatchObject({
      status: "rejected",
      reason: { name: "ResendSendError", code: "500" },
    });

    await vi.waitFor(() => expect(server.droppedAnswers).toBe(1));
  });
});

test("a send whose connection is refused fails with no limit known (B4.8)", async () => {
  // The address of a server that has closed: nobody listens on its port.
  const server = await startResendServer();
  await server.close();
  const { send, limits } = senderTo(server.url);

  expect(await send()).toMatchObject({
    status: "rejected",
    reason: { name: "TypeError", cause: { code: "ECONNREFUSED" } },
  });
  expect(limits).toEqual([null]);
});

describe("the deadline of a send (B4.8)", () => {
  test.concurrent(
    "covers the body of a 429 too: one that never ends is a refusal with no limit known, after 10 s",
    { timeout: 20_000 },
    async ({ onTestFinished }) => {
      const { server, send, limits } = await startProvider({ onTestFinished });
      server.answerWith(withEndlessBody(429));
      const startedAt = performance.now();

      const outcome = await send();

      const elapsed = performance.now() - startedAt;
      expect(outcome).toMatchObject({
        status: "rejected",
        reason: { name: "ResendSendError", code: "429" },
      });
      expect(elapsed).toBeGreaterThan(9_900);
      expect(elapsed).toBeLessThan(13_000);
      expect(limits).toEqual([null]);
      await vi.waitFor(() => expect(server.droppedAnswers).toBe(1));
    },
  );

  test.concurrent(
    "aborts after 10 s a send the provider never answers, with no limit known, and drops its connection",
    { timeout: 20_000 },
    async ({ onTestFinished }) => {
      const { server, send, limits } = await startProvider({ onTestFinished });
      server.answerWith(silent);
      const startedAt = performance.now();

      const outcome = await send();

      const elapsed = performance.now() - startedAt;
      expect(outcome).toMatchObject({
        status: "rejected",
        reason: { name: "TimeoutError" },
      });
      expect(elapsed).toBeGreaterThan(9_900);
      expect(elapsed).toBeLessThan(13_000);
      expect(limits).toEqual([null]);
      await vi.waitFor(() => expect(server.droppedAnswers).toBe(1));
    },
  );
});
