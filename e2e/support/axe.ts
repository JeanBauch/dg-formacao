import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect } from "./test";

// What C1.5 asks of every screen: axe finds no violation of WCAG 2.0 and 2.1
// at the A and AA levels, in the page as the browser shows it. axe cannot
// measure text over a photo or a gradient: TOKENS.md checks those pairs.
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

// The failure lists each rule and each element it found, so the log of a run
// says what to fix without a second look at the page.
export async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(wcagTags)
    .analyze();
  const report = violations.map(
    (violation) =>
      `${violation.id}: ${violation.help}\n${violation.nodes
        .map((node) => `  ${node.html}`)
        .join("\n")}`,
  );
  expect(violations.length, `the axe violations:\n${report.join("\n")}`).toBe(
    0,
  );
}
