import { isIPv6 } from "node:net";
import { format, inspect } from "node:util";

// The parts of a line that look like personal data and are not: each is
// removed from a line before it is checked, and is named here with its reason.
// A line that is no personal data and is found anyway gets an entry here.
const namedExceptions: { name: string; reason: string; pattern: RegExp }[] = [
  {
    name: "the pnpm store folder",
    reason:
      "a package's folder in the pnpm store ends in a hash of its dependencies, which a stack trace prints and which reads as a token",
    pattern: /node_modules[\\/]\.pnpm[\\/][^\\/\s]+/g,
  },
  {
    name: "the IPv4 loopback",
    reason:
      "an address in 127.0.0.0/8 is the machine itself, never a person's address, and a refused connection to the local database prints it",
    pattern: /(?<![\d.])127(?:\.\d{1,3}){3}(?!\.?\d)/g,
  },
  {
    name: "the IPv6 loopback",
    reason:
      "::1 is the machine itself, never a person's address, and a refused connection to the local database prints it, with or without its port",
    pattern: /(?<![\w.])::1(?::\d{1,5})?(?![\w:.])/g,
  },
  {
    name: "Vite's names for a module's imports and exports",
    reason:
      "Vite renames a module's imports and exports in the code it runs (__vite_ssr_import_0__, __vite_ssr_exports__), which an error's message prints and which reads as a token, mixing letters and digits",
    pattern: /__vite_ssr_\w*__/g,
  },
];

// Any address with a hexadecimal digit that stands alone or after a label
// joined by a colon (ip:2001:db8::7), ending at the end of a word, a colon, a
// dot or a prefix length: a time (12:30:45), a host with its port and the bare
// "::" are not one. No candidate is longer than the longest address, so a long
// run of hexadecimal digits, colons and dots is read in a time that grows with
// its length.
const longestIPv6 = "ffff:ffff:ffff:ffff:ffff:ffff:255.255.255.255".length;

function hasIPv6(line: string) {
  for (const { 0: run, index } of line.matchAll(/[\da-f:.]+/gi)) {
    if (!run.includes(":")) continue;
    const before = line[index - 1] ?? "";
    const after = line[index + run.length] ?? "";
    for (let start = 0; start < run.length; start++) {
      if (start === 0 ? /\w/.test(before) : run[start - 1] !== ":") continue;
      const longest = Math.min(run.length, start + longestIPv6);
      for (let end = longest; end > start; end--) {
        if (end === run.length ? /\w/.test(after) : !/[:.]/.test(run[end]))
          continue;
        const candidate = run.slice(start, end);
        if (/[\da-f]/i.test(candidate) && isIPv6(candidate)) return true;
      }
    }
  }
  return false;
}

// A code identifier in camelCase or PascalCase: words that each open with an
// uppercase letter, but the first, at most one acronym of up to five letters,
// a single capital only as the last word, and outside the acronym no six
// consonants in a row.
function isCodeIdentifier(segment: string) {
  const words = segment.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g) ?? [];
  const acronyms = words.filter((word) => /^[A-Z]{2,}$/.test(word));
  return (
    words.every(
      (word, index) =>
        index === 0 ||
        (/^[A-Z]/.test(word) &&
          (word.length > 1 || index === words.length - 1)),
    ) &&
    acronyms.length <= 1 &&
    acronyms.every((acronym) => acronym.length <= 5) &&
    !/[^aeiouy ]{6}/i.test(
      words.map((word) => (acronyms.includes(word) ? " " : word)).join(""),
    )
  );
}

// Letters and digits mixed, or letters in both cases that read as no code
// identifier, in any part between "_" and "-": snake_case and CONSTANT_CASE
// parts hold letters of one case.
function looksRandom(run: string) {
  if (/[a-z]/i.test(run) && /\d/.test(run)) return true;
  return run
    .split(/[_-]/)
    .some(
      (part) =>
        /[a-z]/.test(part) && /[A-Z]/.test(part) && !isCodeIdentifier(part),
    );
}

// Better Auth's session and reset tokens are 24 or 32 letters and digits drawn
// at random: a run of that length is one whatever its draw, so a leak never
// passes on one run and fails on the next. Any other run of 20 or more letters,
// digits, "_" and "-" that looks random is one too (a signed token's parts, a
// base64url value), and so is a standard base64 value (an HMAC signature) whose
// "+", "/" and "=" cut it into shorter runs; a path is not, its parts being
// words. A UUID is not one: it is the pseudonymised identifier the logs use
// (RNF-SEG-13).
function hasToken(line: string) {
  const text = line.replace(/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gi, " ");
  const betterAuthToken = (text.match(/[a-z\d]+/gi) ?? []).some(
    (run) =>
      (run.length === 24 || run.length === 32) &&
      /[a-z]/.test(run) &&
      /[A-Z]/.test(run),
  );
  const randomRun = (text.match(/[\w-]{20,}/g) ?? []).some(looksRandom);
  const base64 = (text.match(/[a-z\d+/]{20,}={0,2}/gi) ?? []).some((run) =>
    /[+=]/.test(run)
      ? looksRandom(run.replace(/[+/=]/g, ""))
      : run.split("/").some((piece) => piece.length >= 4 && looksRandom(piece)),
  );
  return betterAuthToken || randomRun || base64;
}

// The kinds of personal data a line printed by a test must never carry
// (RNF-OBS-01, RNF-SEG-15), each with how it is found in a line.
const personalData: { kind: string; isIn: (line: string) => boolean }[] = [
  {
    // The local part is tried only from the start of a run of its characters,
    // so a long run with no at-sign is read once, not once per position.
    kind: "an e-mail address",
    isIn: (line) =>
      /(?<![\w.%+-])[\w.%+-]+@[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}/i.test(line),
  },
  {
    kind: "an IPv4 address",
    isIn: (line) =>
      /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?!\.?\d)/.test(
        line,
      ),
  },
  { kind: "an IPv6 address", isIn: hasIPv6 },
  { kind: "a token", isIn: hasToken },
];

// The kinds of personal data in a line, read with the escapes a URL or a cookie
// gives the at-sign and the base64 signs decoded, and without the named
// exceptions.
function kindsIn(line: string) {
  let text = line.replace(/%(?:40|2B|2F|3D)/gi, (escape) =>
    decodeURIComponent(escape),
  );
  for (const { pattern } of namedExceptions) text = text.replace(pattern, " ");
  return personalData.filter(({ isIn }) => isIn(text)).map(({ kind }) => kind);
}

// The console's methods a test can print through, each with the line it
// prints, as Node writes it closely enough to find personal data in it. Node's
// `dirxml` is its own copy of `log`, which a wrapper of `log` does not reach.
const methods = {
  error: format,
  warn: format,
  info: format,
  log: format,
  dirxml: format,
  debug: format,
  dir: (item: unknown, options?: object) =>
    inspect(item, { customInspect: false, ...options }),
  trace: (...args: unknown[]) => `Trace: ${format(...args)}`,
  table: (data: unknown) => inspect(data),
} satisfies Record<string, (...args: never[]) => string>;

type Level = keyof typeof methods;
type ConsoleMethod = (...args: unknown[]) => void;

const levels = Object.keys(methods) as Level[];

// What the guard keeps of the current test: the kinds of personal data its
// lines carried, the wrappers installed for it, and the texts of the
// `printedDuring` calls running, the innermost last.
let kindsFound: Set<string> | undefined;
let installed: Map<Level, ConsoleMethod> | undefined;
const captures: string[][] = [];

// The line printed through a console's method, checked during a test: a line
// with personal data is withheld from the terminal and noted, a clean one goes
// on. Outside a test, as when a file loads, every line goes on unchecked. The
// innermost `printedDuring` running keeps the line instead of the terminal.
function print(level: Level, original: ConsoleMethod, args: unknown[]) {
  const line = (methods[level] as (...args: unknown[]) => string)(...args);
  const found = kindsFound ? kindsIn(line) : [];
  for (const kind of found) kindsFound?.add(kind);
  const capture = captures.at(-1);
  if (capture) capture.push(line);
  else if (found.length === 0) original(...args);
}

// Every wrapper the guard made, in this file's load or an earlier one, with the
// method it wraps: installing the guard again, as each test file's setup does,
// replaces the wrapper instead of wrapping it. A method a suite put in its
// place, a spy included, is no wrapper of the guard's.
const registry = Symbol.for("dg-formacao.console-guard.originals");
const originalMethod: WeakMap<ConsoleMethod, ConsoleMethod> = ((
  globalThis as Record<symbol, unknown>
)[registry] ??= new WeakMap()) as WeakMap<ConsoleMethod, ConsoleMethod>;

function installConsoleWrappers() {
  const wrappers = new Map<Level, ConsoleMethod>();
  for (const level of levels) {
    const current = console[level] as ConsoleMethod;
    const original = originalMethod.get(current) ?? current;
    const wrapper: ConsoleMethod = (...args) => print(level, original, args);
    originalMethod.set(wrapper, original);
    (console as unknown as Record<Level, ConsoleMethod>)[level] = wrapper;
    wrappers.set(level, wrapper);
  }
  return wrappers;
}

// Starts watching what the current test prints. A `printedDuring` a test left
// running, as when it timed out, keeps nothing of the next test's lines.
export function watchConsole() {
  captures.length = 0;
  installed = installConsoleWrappers();
  kindsFound = new Set();
}

// Stops watching, and fails the test named here when a line it printed carried
// personal data, or when it put another function in place of a console's
// method, past which its lines skipped the guard. The message names the kinds
// found and the test, never the line, which never reached the terminal.
export function checkConsole(testName: string) {
  const found = kindsFound;
  const wrappers = installed;
  kindsFound = undefined;
  installed = undefined;
  const replaced = levels.filter(
    (level) => wrappers && console[level] !== wrappers.get(level),
  );
  const problems = [
    ...(found && found.size > 0
      ? [
          `printed to the console a line with ${[...found].join(" and ")}. ` +
            "The line was withheld: a log never carries personal data (RNF-OBS-01).",
        ]
      : []),
    ...(replaced.length > 0
      ? [
          `replaced ${replaced.map((level) => `console.${level}`).join(" and ")}, ` +
            "so its lines skipped the check for personal data. " +
            "Read what a test prints with printedDuring instead.",
        ]
      : []),
  ];
  if (problems.length === 0) return;
  throw new Error(`The test "${testName}" ${problems.join(" It also ")}`);
}

// What `run` returns, and everything printed to the console while it ran, as
// one text: Better Auth's logger, its router and the app's own logs print
// there. Nothing reaches the terminal meanwhile.
export async function printedDuring<T>(run: () => Promise<T>) {
  if (!installed) installConsoleWrappers();
  const printed: string[] = [];
  captures.push(printed);
  try {
    return { result: await run(), printed: printed.join("\n") };
  } finally {
    const index = captures.lastIndexOf(printed);
    if (index >= 0) captures.splice(index, 1);
  }
}
