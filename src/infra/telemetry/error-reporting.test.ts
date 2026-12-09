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

describe("an e-mail", () => {
  test.each([
    ["falha para pessoa%40exemplo.test", "falha para [email]"],
    ["falha para joão@exemplo.com.br", "falha para [email]"],
  ])("is masked whole: %s", (message, sent) => {
    expect(sentMessage(message)).toBe(sent);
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
