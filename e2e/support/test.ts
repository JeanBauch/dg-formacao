import { test as base } from "@playwright/test";
import {
  assertNoUndeclaredCspViolations,
  type ExpectedCspViolations,
  expectedCspViolations,
  watchCspViolations,
} from "./csp-violations";
import { threeEnginesTag } from "./engines";
import { type LinkKey, probeLinkKey } from "./keyboard";

export { expect } from "@playwright/test";
export type { CspViolation } from "./csp-violations";

// The tests marked to run on Chromium, Firefox and WebKit, not on Chromium
// alone (C1.7): `test("...", threeEngines, async ({ page }) => ...)`.
export const threeEngines = { tag: threeEnginesTag };

let issued = 0;

// A simulated client IP for each test, sent in `x-forwarded-for` by its browser
// and its request context, so the rate limit, which counts per IP, never
// carries over from one test to another. The tests' own helper counts in its
// process, and Playwright runs several processes, its workers, at once: here
// each test takes a /64 network of its own, of the range RFC 3849 reserves for
// documentation, named by its worker's index, which no other worker of the run
// has, and by its number in that worker. Better Auth's rate limit counts an
// IPv6 client by its /64, so no two tests share a counter.
// The fixture's callback is named `provide`, not Playwright's usual `use`,
// which the React hooks rule would take for React's.
//
// The suite's browser contexts listen to the violations of the content
// security policy (C5.6). The check is made by the `context` fixture itself,
// after the test and before the context closes: a fixture apart, that no
// other depends on, ends after the context and could miss the last violation.
// A test with no browser opens no context, so it has nothing to check. A test
// that breaks the policy on purpose declares it with
// `cspViolations.expect({ directive, blockedUrl })`.
// `linkKey` is the key that moves the focus to a link in the engine of the run
// (Nota 3 of the F3), asked once per worker, by the tests that take it
// (e2e/support/keyboard.ts).
export const test = base.extend<
  { cspViolations: ExpectedCspViolations },
  { linkKey: LinkKey }
>({
  linkKey: [
    async ({ browser }, provide) => {
      await provide(await probeLinkKey(browser));
    },
    { scope: "worker" },
  ],
  cspViolations: async ({}, provide) => {
    await provide(expectedCspViolations());
  },
  context: async ({ context, cspViolations }, provide) => {
    const watch = await watchCspViolations(context);
    await provide(context);
    assertNoUndeclaredCspViolations(await watch.seen(), cspViolations.declared);
  },
  extraHTTPHeaders: async ({}, provide, testInfo) => {
    issued += 1;
    const network = `2001:db8:${(testInfo.workerIndex + 1).toString(16)}:${issued.toString(16)}`;
    await provide({ "x-forwarded-for": `${network}::1` });
  },
});
