import {
  afterEach,
  beforeEach,
  describe,
  expect,
  onTestFailed,
  onTestFinished,
  test,
  vi,
} from "vitest";
import { printedDuring } from "@/test/console";

// B4.1: every database test (seams 1 and 2) fails when a line it prints to the
// console carries an e-mail, an IPv4 or IPv6 address or a token, with a message
// that names the kind of data and the test, never the value. These tests run
// in the database project, where the guard is on as in every other suite: a
// test meant to fail is marked `fails`, and what it failed with is kept here
// for the tests that read it, after `undo` puts back what the test changed.
const failures = new Map<string, string[]>();

function keepFailure(undo?: () => void) {
  onTestFailed(({ task }) => {
    undo?.();
    failures.set(
      task.name,
      (task.result?.errors ?? []).map((error) => error.message ?? ""),
    );
  });
}

// The failure of the test named here names the kind of data and the test,
// without the value.
function expectFailureOf(name: string, kind: string, value: string) {
  const messages = failures.get(name) ?? [];

  expect(messages.some((message) => message.includes(kind))).toBe(true);
  expect(messages.some((message) => message.includes(name))).toBe(true);
  expect(messages.some((message) => message.includes(value))).toBe(false);
}

const printLog = (line: string) => console.log(line);

// A line of each kind, with the value it carries, printed at a different level
// or through a different console method. The values are fictitious: a domain
// and ranges reserved for documentation (RFC 2606, RFC 5737 and RFC 3849), an
// IPv6 address in a reserved block (::7) and tokens made up here.
const dirtyLines = [
  {
    label: "an e-mail address",
    kind: "an e-mail address",
    value: "maria.ficticia@example.com",
    print: (line: string) => console.error(line),
  },
  {
    label: "a percent-encoded e-mail address",
    kind: "an e-mail address",
    value: "/reset?email=maria%40example.com",
    print: printLog,
  },
  {
    label: "an IPv4 address",
    kind: "an IPv4 address",
    value: "203.0.113.7",
    print: (line: string) => console.warn(line),
  },
  {
    label: "an IPv6 address",
    kind: "an IPv6 address",
    value: "2001:db8:0:1::7",
    print: (line: string) => console.info(line),
  },
  {
    label: "an IPv6 address ending in ::",
    kind: "an IPv6 address",
    value: "2001:db8::",
    print: printLog,
  },
  {
    label: "an IPv6 network with its prefix",
    kind: "an IPv6 address",
    value: "Key (ip)=(2001:db8:0:1::/64)",
    print: printLog,
  },
  {
    label: "an IPv6 address after a label",
    kind: "an IPv6 address",
    value: "ip:2001:db8::7",
    print: printLog,
  },
  {
    label: "a :: address after a label",
    kind: "an IPv6 address",
    value: "addr:::7",
    print: printLog,
  },
  {
    label: "an IPv4 address with its port",
    kind: "an IPv4 address",
    value: "connect ECONNREFUSED 203.0.113.7:5432",
    print: printLog,
  },
  {
    label: "an IPv6 address with its port",
    kind: "an IPv6 address",
    value: "connect ECONNREFUSED 2001:db8::7:5432",
    print: printLog,
  },
  {
    label: "an IPv6 address before a dot and a word",
    kind: "an IPv6 address",
    value: "2001:db8::7.Next",
    print: printLog,
  },
  {
    label: "a token",
    kind: "a token",
    value: "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY",
    print: (line: string) => console.debug(line),
  },
  {
    label: "a reset token without digits",
    kind: "a token",
    value: "QwErTyUiOpAsDfGhJkLzXcVb",
    print: printLog,
  },
  {
    label: "a bearer token without digits",
    kind: "a token",
    value: "Bearer abcdefghijklmnopqrstuvwxyzABCDEF",
    print: printLog,
  },
  {
    label: "a random value of letters only",
    kind: "a token",
    value: "kQzWxPvRtYbNmLsJdHgFc",
    print: printLog,
  },
  {
    label: "a base64 signature",
    kind: "a token",
    value: "Ab+/Cd3eF+gH/iJ4kL+mN/oP5qR+sT/u=",
    print: printLog,
  },
  {
    label: "an e-mail address in console.dir",
    kind: "an e-mail address",
    value: "maria.ficticia@example.com",
    print: (line: string) => console.dir({ line }),
  },
  {
    label: "an e-mail address in console.trace",
    kind: "an e-mail address",
    value: "maria.ficticia@example.com",
    print: (line: string) => console.trace(line),
  },
  {
    label: "an e-mail address in console.table",
    kind: "an e-mail address",
    value: "maria.ficticia@example.com",
    print: (line: string) => console.table([{ line }]),
  },
  {
    label: "an e-mail address in console.dirxml",
    kind: "an e-mail address",
    value: "maria.ficticia@example.com",
    print: (line: string) => console.dirxml(line),
  },
];

const dirtyLine = (value: string) =>
  `Request refused for ${value} by the rate limit`;

const failingName = (label: string) => `a line with ${label} fails the test`;
const capturedName = (label: string) =>
  `a line with ${label}, inside printedDuring, fails the test`;

test.fails.for(dirtyLines)("a line with $label fails the test", (line) => {
  keepFailure();
  line.print(dirtyLine(line.value));
});

// The lines a test reads with `printedDuring` stay off the terminal, and the
// guard still sees them.
test.fails.for(dirtyLines)(
  "a line with $label, inside printedDuring, fails the test",
  async (line) => {
    keepFailure();
    await printedDuring(async () => line.print(dirtyLine(line.value)));
  },
);

test.for(dirtyLines)(
  "the failure of a line with $label names the kind and the test, without the value",
  ({ label, kind, value }) => {
    for (const name of [failingName(label), capturedName(label)]) {
      const messages = failures.get(name);

      expect(messages).toHaveLength(1);
      expectFailureOf(name, kind, value);
    }
  },
);

// The lines printed after the test, by its own cleanups, count too, and a
// cleanup that throws first does not drop the guard's failure.
const email = "maria.ficticia@example.com";

test.fails(
  "a line printed by the test's onTestFinished callback fails the test",
  () => {
    keepFailure();
    onTestFinished(() => console.log(dirtyLine(email)));
  },
);

describe("with a beforeEach that returns a cleanup", () => {
  beforeEach(() => () => console.log(dirtyLine(email)));

  test.fails("a line printed by the cleanup fails the test", () => {
    keepFailure();
  });
});

describe("with an afterEach that throws", () => {
  afterEach(() => {
    throw new Error("The cleanup failed");
  });

  test.fails("a line printed by the test still fails it", () => {
    keepFailure();
    console.log(dirtyLine(email));
  });
});

test.for([
  "a line printed by the test's onTestFinished callback fails the test",
  "a line printed by the cleanup fails the test",
  "a line printed by the test still fails it",
])(
  "the failure of the test %s names the kind and the test, without the value",
  (name) => {
    expectFailureOf(name, "an e-mail address", email);
  },
);

// A test that puts another function in place of a console's method, a spy
// that prints nothing included, prints past the guard: it fails, and is told
// to read what it prints with `printedDuring`.
test.fails("a test that replaces a console method fails", async () => {
  const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
  keepFailure(() => spy.mockRestore());
  console.warn(dirtyLine(email));
  await printedDuring(async () => console.warn("A clean line"));
});

test("the failure of a test that replaces a console method names the method, the test and printedDuring", () => {
  const name = "a test that replaces a console method fails";
  const messages = failures.get(name);

  expect(messages).toHaveLength(1);
  expect(messages?.[0]).toContain("console.warn");
  expect(messages?.[0]).toContain(name);
  expect(messages?.[0]).toContain("printedDuring");
  expect(messages?.[0]).not.toContain(email);
});

// What the database tests print and is no personal data: a UUID, the
// pseudonymised identifier logs use (RNF-SEG-13), a time, a version, a
// database's error code, paths, a host with its port, code identifiers, a
// stack frame in the pnpm store, a refused connection to the machine itself
// and the names Vite gives a module's imports.
const cleanLines = [
  {
    label: "a UUID, a time, a version, a code, a path and a host with its port",
    line: "INFO [Better Auth]: profile 0192f8a0-7c1e-7b3a-9f21-4d5e6f708192 at 12:30:45, better-auth 1.7.15, code 42501, /api/auth/reset-password, localhost:5432, ::",
  },
  {
    label: "code identifiers",
    line: "TypeError [ERR_INVALID_ARG_TYPE]: createVerificationToken failed at processTicksAndRejections (node:internal/process/task_queues:105:5) in XMLHttpRequestEventTarget",
  },
  {
    label: "paths and a URL",
    line: "src/data/auth/password-reset.db.test.ts and file:///home/dev/app/src/test/console.ts:12:5 for https://app.example.com/api/auth/reset-password?callbackURL=/entrar",
  },
  {
    label: "a stack frame in the pnpm store",
    line: "    at runTest (file:///home/dev/app/node_modules/.pnpm/vitest@5.1.0_@types+node@24_d14fdc80e1fff0ad8a15b65f8bcb0a9e/node_modules/vitest/dist/chunks/run.CjdgFZiW.js:3925:11)",
  },
  {
    label: "the IPv4 loopback with its port",
    line: "Error: connect ECONNREFUSED 127.0.0.1:5432 at TCPConnectWrap.afterConnect",
  },
  {
    label: "the IPv6 loopback with its port",
    line: "Error: connect ECONNREFUSED ::1:5432 { address: '::1', port: 5432 } for http://[::1]:3000",
  },
  {
    label: "Vite's names for a module's imports",
    line: "TypeError: __vite_ssr_import_0__.foo is not a function at __vite_ssr_dynamic_import__ in __vite_ssr_exports__",
  },
];

test.for(cleanLines)(
  "a line with $label passes and reaches printedDuring as it was printed",
  async ({ line }) => {
    const { printed } = await printedDuring(async () => console.log(line));

    expect(printed).toBe(line);
  },
);

// A long line, such as a rendered e-mail's HTML, a provider's response body or
// a hex dump, is checked in a time that grows with its length: a test that
// prints one does not slow down by seconds. The bound is generous, so a busy
// machine does not fail it.
const longCleanLines = [
  {
    label: "60,000 word characters with no at-sign",
    line: "a".repeat(60_000),
  },
  {
    label: "60,000 hex digits and colons",
    line: "abcde:".repeat(10_000),
  },
];

test.for(longCleanLines)(
  "a line of $label is checked in well under a second",
  async ({ line }) => {
    const start = performance.now();
    await printedDuring(async () => console.log(line));

    expect(performance.now() - start).toBeLessThan(500);
  },
);

// A `printedDuring` a test leaves running, as when the test times out before
// awaiting it, keeps none of the next test's lines, and when it settles it
// leaves the next test's own `printedDuring` in place.
let releaseLeftRunning = () => {};
let leftRunning: Promise<{ printed: string }> | undefined;

test("a test leaves a printedDuring running", () => {
  leftRunning = printedDuring(
    () =>
      new Promise<void>((resolve) => {
        releaseLeftRunning = resolve;
      }),
  );
});

test("the next test's lines skip the printedDuring left running", async () => {
  console.log("A clean line of the next test");

  const { printed } = await printedDuring(async () => {
    releaseLeftRunning();
    await leftRunning;
    console.log("A line after the earlier one settled");
  });

  expect((await leftRunning)?.printed).toBe("");
  expect(printed).toBe("A line after the earlier one settled");
});
