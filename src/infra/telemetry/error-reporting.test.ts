import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, test } from "vitest";
import { withoutPersonalData } from "./error-reporting";

// What of an event may leave the app (B4.4): the texts and the URLs of an event
// of the browser, whose failure keeps its message.

// The message of an event's failure, as it would leave the app.
function sentMessage(value: string) {
  const event: ErrorEvent = {
    type: undefined,
    exception: { values: [{ type: "Error", value }] },
  };
  return withoutPersonalData(event).exception?.values?.[0]?.value;
}

// A script inline in the page names the page's address as its file.
describe("the frames of a failure's stack", () => {
  test("name their file without the query or the token of the address", () => {
    const token = "abc123token";
    const event: ErrorEvent = {
      type: undefined,
      exception: {
        values: [
          {
            type: "Error",
            value: "falha",
            stacktrace: {
              frames: [
                {
                  filename: `app:///redefinir-senha?token=${token}`,
                  abs_path: `https://dg-formacao.test/redefinir-senha?token=${token}#topo`,
                },
                {
                  filename: `app:///api/auth/reset-password/${token}`,
                  abs_path: `https://dg-formacao.test/api/auth/reset-password/${token}`,
                },
              ],
            },
          },
        ],
      },
    };

    const frames =
      withoutPersonalData(event).exception?.values?.[0]?.stacktrace?.frames;

    expect(frames).toEqual([
      {
        filename: "app:///redefinir-senha",
        abs_path: "https://dg-formacao.test/redefinir-senha",
      },
      {
        filename: "app:///api/auth/reset-password/[token]",
        abs_path: "https://dg-formacao.test/api/auth/reset-password/[token]",
      },
    ]);
  });
});

// A browser's error quotes the page's address, with its query and its path.
describe("an address in a text", () => {
  test.each([
    [
      "SecurityError: Failed to read the 'localStorage' property from 'Window': access is denied for URL 'https://dg-formacao.test/redefinir-senha?token=abc123token#topo'.",
      "SecurityError: Failed to read the 'localStorage' property from 'Window': access is denied for URL 'https://dg-formacao.test/redefinir-senha'.",
    ],
    [
      "falha ao abrir https://dg-formacao.test/api/auth/reset-password/abc123token?callbackURL=/conta",
      "falha ao abrir https://dg-formacao.test/api/auth/reset-password/[token]",
    ],
    [
      "falha ao navegar para /redefinir-senha?token=abc123token.",
      "falha ao navegar para /redefinir-senha",
    ],
    [
      "falha em /api/auth/reset-password/abc123token",
      "falha em /api/auth/reset-password/[token]",
    ],
  ])("loses its query and its token: %s", (message, sent) => {
    expect(sentMessage(message)).toBe(sent);
  });

  test("loses them in the event's message and in a breadcrumb's", () => {
    const event: ErrorEvent = {
      type: undefined,
      message: "falha em https://dg-formacao.test/redefinir-senha?token=abc",
      breadcrumbs: [
        { message: "abriu https://dg-formacao.test/redefinir-senha?token=abc" },
      ],
    };

    const sent = withoutPersonalData(event);

    expect(sent.message).toBe(
      "falha em https://dg-formacao.test/redefinir-senha",
    );
    expect(sent.breadcrumbs?.[0]?.message).toBe(
      "abriu https://dg-formacao.test/redefinir-senha",
    );
  });
});

describe("an e-mail", () => {
  test.each([
    ["falha para pessoa%40exemplo.test", "falha para [email]"],
    ["falha para pessoa%2540exemplo.test", "falha para [email]"],
    ["falha para joão@exemplo.com.br", "falha para [email]"],
  ])("is masked whole: %s", (message, sent) => {
    expect(sentMessage(message)).toBe(sent);
  });
});

// The browser masks on its main thread: a long text must not hold it.
describe("a long text", () => {
  test("is masked in a time that grows with its length, not with its square", () => {
    const text = `falha ${"a".repeat(100_000)}`;

    const started = performance.now();
    sentMessage(text);
    const took = performance.now() - started;

    expect(took).toBeLessThan(1000);
  });
});

describe("an IP address", () => {
  test.each([
    ["falha de 203.0.113.9.", "falha de [ip]."],
    ["falha de ::ffff:203.0.113.9.", "falha de ::ffff:[ip]."],
  ])("at the end of a sentence is masked: %s", (message, sent) => {
    expect(sentMessage(message)).toBe(sent);
  });
});
