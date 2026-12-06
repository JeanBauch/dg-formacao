import { isIPv6 } from "node:net";
import { format } from "node:util";

// The kinds of personal data a line printed by a test must never carry
// (RNF-OBS-01, RNF-SEG-15), each with how it is found in a line.
const personalData: { kind: string; isIn: (line: string) => boolean }[] = [
  {
    kind: "an e-mail address",
    isIn: (line) =>
      /[\w.%+-]+@[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}/i.test(line),
  },
  {
    kind: "an IPv4 address",
    isIn: (line) =>
      /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?!\.?\d)/.test(
        line,
      ),
  },
  {
    // Any run of letters, digits, colons and dots that reads as an IPv6
    // address with at least one digit: a time (12:30:45), a host with its port
    // and the bare "::" do not.
    kind: "an IPv6 address",
    isIn: (line) =>
      (line.match(/[\da-z:.%]*:[\da-z:.%]*/gi) ?? []).some((run) => {
        const candidate = run.replace(/[.:]+$/, "");
        return /[\da-f]/i.test(candidate) && isIPv6(candidate);
      }),
  },
  {
    // A run of 20 or more letters, digits, "_" and "-" with both letters and
    // digits: Better Auth's session and reset tokens, a signed token's parts
    // and a random base64url value. A UUID is not one: it is the pseudonymised
    // identifier the logs use (RNF-SEG-13).
    kind: "a token",
    isIn: (line) =>
      (
        line
          .replace(/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gi, " ")
          .match(/[\w-]{20,}/g) ?? []
      ).some((run) => /[a-z]/i.test(run) && /\d/.test(run)),
  },
];

// The console's methods a test can print through.
const levels = ["error", "warn", "info", "log", "debug"] as const;

// What the guard keeps of the current test: the kinds of personal data its
// lines carried, and the texts of the `printedDuring` calls running, the
// innermost last.
let watched: Set<string> | undefined;
const captures: string[][] = [];

// The line printed through a console's method, checked during a test: a line
// with personal data is withheld from the terminal and noted, a clean one goes
// on. Outside a test, as when a file loads, every line goes on unchecked. The
// innermost `printedDuring` running keeps the line instead of the terminal.
function print(original: (...args: unknown[]) => void, args: unknown[]) {
  const line = format(...args);
  const found = watched ? personalData.filter(({ isIn }) => isIn(line)) : [];
  for (const { kind } of found) watched?.add(kind);
  const capture = captures.at(-1);
  if (capture) capture.push(line);
  else if (found.length === 0) original(...args);
}

// Each console method's wrapper keeps the method it wraps, so installing the
// guard again, as each test file's setup does, replaces the wrapper instead of
// wrapping it.
const wrapped = Symbol.for("dg-formacao.console-guard.original");

type ConsoleMethod = ((...args: unknown[]) => void) & {
  [wrapped]?: (...args: unknown[]) => void;
};

function installConsoleWrappers() {
  for (const level of levels) {
    const current = console[level] as ConsoleMethod;
    const original = current[wrapped] ?? current;
    const wrapper: ConsoleMethod = (...args) => print(original, args);
    wrapper[wrapped] = original;
    console[level] = wrapper;
  }
}

// Starts watching what the current test prints.
export function watchConsole() {
  installConsoleWrappers();
  watched = new Set();
}

// Stops watching, and fails the test named here when a line it printed carried
// personal data: the message names the kinds found and the test, never the
// line, which never reached the terminal.
export function checkConsole(testName: string) {
  const found = watched;
  watched = undefined;
  if (!found || found.size === 0) return;
  throw new Error(
    `The test "${testName}" printed to the console a line with ${[...found].join(" and ")}. ` +
      "The line was withheld: a log never carries personal data (RNF-OBS-01).",
  );
}

// What `run` returns, and everything printed to the console while it ran, as
// one text: Better Auth's logger, its router and the app's own logs print
// there. Nothing reaches the terminal meanwhile.
export async function printedDuring<T>(run: () => Promise<T>) {
  installConsoleWrappers();
  const printed: string[] = [];
  captures.push(printed);
  try {
    return { result: await run(), printed: printed.join("\n") };
  } finally {
    captures.splice(captures.lastIndexOf(printed), 1);
  }
}
