import { expect, onTestFailed, test } from "vitest";
import { printedDuring } from "@/test/console";

// B4.1: every database test (seams 1 and 2) fails when a line it prints to the
// console carries an e-mail, an IPv4 or IPv6 address or a token, with a message
// that names the kind of data and the test, never the value. These tests run
// in the database project, where the guard is on as in every other suite: a
// test meant to fail is marked `fails`, and what it failed with is kept here
// for the tests that read it.
const failures = new Map<string, string[]>();

function keepFailure() {
  onTestFailed(({ task }) => {
    failures.set(
      task.name,
      (task.result?.errors ?? []).map((error) => error.message ?? ""),
    );
  });
}

// A line of each kind, with the value it carries, printed at a different level
// each. The values are fictitious: a domain and ranges reserved for
// documentation (RFC 2606, RFC 5737 and RFC 3849), and a token made up here.
const dirtyLines = [
  {
    kind: "an e-mail address",
    value: "maria.ficticia@example.com",
    print: (line: string) => console.error(line),
  },
  {
    kind: "an IPv4 address",
    value: "203.0.113.7",
    print: (line: string) => console.warn(line),
  },
  {
    kind: "an IPv6 address",
    value: "2001:db8:0:1::7",
    print: (line: string) => console.info(line),
  },
  {
    kind: "a token",
    value: "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY",
    print: (line: string) => console.log(line),
  },
];

const failingName = (kind: string) => `a line with ${kind} fails the test`;
const capturedName = (kind: string) =>
  `a line with ${kind}, inside printedDuring, fails the test`;

test.fails.for(dirtyLines)("a line with $kind fails the test", (line) => {
  keepFailure();
  line.print(`Request refused for ${line.value} by the rate limit`);
});

// The lines a test reads with `printedDuring` stay off the terminal, and the
// guard still sees them.
test.fails.for(dirtyLines)(
  "a line with $kind, inside printedDuring, fails the test",
  async (line) => {
    keepFailure();
    await printedDuring(async () =>
      line.print(`Request refused for ${line.value} by the rate limit`),
    );
  },
);

test.for(dirtyLines)(
  "the failure of a line with $kind names the kind and the test, without the value",
  ({ kind, value }) => {
    for (const name of [failingName(kind), capturedName(kind)]) {
      const messages = failures.get(name);

      expect(messages).toHaveLength(1);
      expect(messages?.[0]).toContain(kind);
      expect(messages?.[0]).toContain(name);
      expect(messages?.[0]).not.toContain(value);
    }
  },
);

// What the database tests print today and is no personal data: a UUID, the
// pseudonymised identifier logs use (RNF-SEG-13), a time, a version, a
// database's error code, a path and a host with its port.
test("a clean line passes and reaches printedDuring as it was printed", async () => {
  const line =
    "INFO [Better Auth]: profile 0192f8a0-7c1e-7b3a-9f21-4d5e6f708192 at 12:30:45, better-auth 1.7.15, code 42501, /api/auth/reset-password, localhost:5432";

  const { printed } = await printedDuring(async () => console.log(line));

  expect(printed).toBe(line);
});
