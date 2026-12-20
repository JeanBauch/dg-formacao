import type { Page } from "@playwright/test";
import { expectNoAxeViolations } from "./support/axe";
import {
  assertNoUndeclaredCspViolations,
  flush,
} from "./support/csp-violations";
import { expect, test } from "./support/test";

// Seam 5 (C5.4 to C5.6), on Chromium alone, against the production server: the
// policy as the browser applies it. The headers' own values are in
// security-headers.spec.ts.

const thirdPartyScript = "http://outro-site.test/terceiro.js";

// Adds a script of this address to the page the browser is on, and answers
// what the browser says of it: the violation it reports, or null when the
// script loads. The address is answered by Playwright, not by the network, so
// a script that runs is one the policy let through.
async function addScriptOf(page: Page, address: string) {
  await page.route(address, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: "window.thirdPartyScriptRan = true;",
    }),
  );
  return page.evaluate(
    (src) =>
      new Promise<{ directive: string; blockedUrl: string } | null>(
        (resolve) => {
          document.addEventListener(
            "securitypolicyviolation",
            (event) =>
              resolve({
                directive: event.effectiveDirective,
                blockedUrl: event.blockedURI,
              }),
            { once: true },
          );
          const script = document.createElement("script");
          script.src = src;
          script.onload = () => resolve(null);
          document.head.append(script);
        },
      ),
    address,
  );
}

test("a script of another site that something tries to load is barred, and does not run (C5.5)", async ({
  page,
  cspViolations,
}) => {
  await page.goto("/");

  const violation = await addScriptOf(page, thirdPartyScript);

  expect(violation).toEqual({
    directive: "script-src-elem",
    blockedUrl: thirdPartyScript,
  });
  expect(
    await page.evaluate(
      () => (window as { thirdPartyScriptRan?: boolean }).thirdPartyScriptRan,
    ),
  ).toBeUndefined();
  // The violation is what this test is about: the common test lets it pass.
  cspViolations.expect({
    directive: "script-src-elem",
    blockedUrl: thirdPartyScript,
  });
});

// The sign-in page is the first with a form and the library's own scripts: axe
// runs its checks in the page, which the policy lets it do, and no violation
// shows (the common test fails the test on one).
test("the sign-in page passes axe with the policy on (C5.4, C5.6)", async ({
  page,
}) => {
  await page.goto("/entrar");

  await expectNoAxeViolations(page);
});

// C5.6: the common test is what fails a test whose page violates the policy.
test.describe("the common test's watch over the policy's violations (C5.6)", () => {
  // The test below breaks the policy and declares nothing: it passes only
  // when the common test fails it at the end.
  test("a test whose page violates the policy, with no declaration, fails", async ({
    page,
  }) => {
    test.fail();
    await page.goto("/");

    await addScriptOf(page, thirdPartyScript);
  });

  test("the failure lists the directive and the blocked address of each violation not declared", () => {
    const declared = [
      { directive: "img-src", blockedUrl: "http://outro-site.test/a.png" },
    ];
    const check = () =>
      assertNoUndeclaredCspViolations(
        [
          { directive: "script-src-elem", blockedUrl: thirdPartyScript },
          { directive: "img-src", blockedUrl: "http://outro-site.test/a.png" },
          { directive: "connect-src", blockedUrl: "http://outro-site.test/b" },
        ],
        declared,
      );

    expect(check).toThrow(`- script-src-elem: ${thirdPartyScript}`);
    expect(check).toThrow("- connect-src: http://outro-site.test/b");
    expect(check).not.toThrow("- img-src");
  });

  test("a violation declared passes, and no violation passes", () => {
    const violation = { directive: "frame-src", blockedUrl: "http://x.test/" };

    expect(() =>
      assertNoUndeclaredCspViolations([violation], [violation]),
    ).not.toThrow();
    expect(() => assertNoUndeclaredCspViolations([], [])).not.toThrow();
  });
});

// The watch round-trips each page before it reads the violations. A test that
// ends right after a click that navigates leaves the page between two
// documents, where the round trip fails with the old document's context
// destroyed: the watch waits for the navigation to settle and asks once more.
test.describe("emptying a page that is navigating (C5.6)", () => {
  test("a page that navigates at that very moment is emptied once the navigation settles", async ({
    page,
  }) => {
    await page.goto("/");

    // No wait between the navigation's start and the round trip.
    await page.evaluate(() => {
      setTimeout(() => {
        location.href = new URL("/entrar", location.origin).href;
      }, 0);
    });

    await flush(page);
  });

  test("a page the test closed is let go", async ({ page }) => {
    await page.goto("/");
    await page.close();

    await flush(page);
  });
});
