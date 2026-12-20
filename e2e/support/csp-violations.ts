import type { BrowserContext, Page } from "@playwright/test";

// What C5.6 asks of every screen the E2E opens: the browser reports no
// violation of the content security policy. Each page of a context tells the
// test about the violations it sees, through the `securitypolicyviolation`
// event of its document; a request made without a document, as `request` and
// `page.request` do, has no policy to violate.

export type CspViolation = {
  // The directive that barred it, as the browser names it (`script-src-elem`).
  directive: string;
  // The address the browser barred, whole; "inline" and "eval" for those.
  blockedUrl: string;
};

// What the test declares: the violations it causes on purpose.
export type ExpectedCspViolations = {
  expect(violation: CspViolation): void;
  readonly declared: readonly CspViolation[];
};

export function expectedCspViolations(): ExpectedCspViolations {
  const declared: CspViolation[] = [];
  return {
    expect: (violation) => {
      declared.push(violation);
    },
    declared,
  };
}

const targetClosed =
  /Target (?:page, context or browser )?(?:has been )?closed/;
const navigated = /Execution context was destroyed/;

// A round trip to the page, so the violations it reported reach the watch
// before they are read. A page a test closed is let go: what it reported before
// closing is all the watch sees of it, and a report lost as its target was
// destroyed is the known limit of the watch. A page in the middle of a
// navigation, which a test that ends right after a click can leave, is waited
// for until it settles and asked once more. Any other failure is the watch's
// own, and says which page it could not empty.
export async function flush(page: Page) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await page.evaluate(() => 0);
      return;
    } catch (error) {
      if (page.isClosed() || targetClosed.test(String(error))) return;
      if (attempt === 1 && navigated.test(String(error))) {
        await page.waitForLoadState("load");
        continue;
      }
      throw new Error(
        `The watch over the content security policy could not empty the page ${page.url()}: ${String(error)}`,
        { cause: error },
      );
    }
  }
}

const bindingName = "reportCspViolation";

// Listens to every page of the context, the frames and the pages it opens
// later, from the first script of each. The check is made by the caller at the
// end of the test, before the context closes.
export async function watchCspViolations(context: BrowserContext) {
  const violations: CspViolation[] = [];
  await context.exposeBinding(
    bindingName,
    (_source, violation: CspViolation) => {
      violations.push(violation);
    },
  );
  await context.addInitScript((name) => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const report = (window as unknown as Record<string, unknown>)[name];
      if (typeof report !== "function") return;
      void report({
        directive: event.effectiveDirective,
        blockedUrl: event.blockedURI,
      });
    });
  }, bindingName);

  return {
    // The violations reported so far: a round trip to each page first, since
    // the browser delivers its messages in order and the last violation may
    // still be on its way.
    async seen() {
      await Promise.all(context.pages().map(flush));
      return violations.slice();
    },
  };
}

// Throws, listing the directive and the blocked address of each violation the
// test did not declare. A declaration covers every occurrence of its pair.
export function assertNoUndeclaredCspViolations(
  seen: readonly CspViolation[],
  declared: readonly CspViolation[],
) {
  const undeclared = seen.filter(
    (violation) =>
      !declared.some(
        ({ directive, blockedUrl }) =>
          directive === violation.directive &&
          blockedUrl === violation.blockedUrl,
      ),
  );
  if (undeclared.length === 0) return;

  const lines = undeclared.map(
    ({ directive, blockedUrl }) => `- ${directive}: ${blockedUrl}`,
  );
  throw new Error(
    [
      `The browser reported ${undeclared.length} violation(s) of the content security policy that the test did not declare:`,
      ...lines,
    ].join("\n"),
  );
}
