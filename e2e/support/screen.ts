import type { Locator, Page } from "@playwright/test";
import { baseUrl } from "./environment";
import { expect } from "./test";

// What A3.11 asks of every screen of the story 21, checked on the page the
// browser shows.

// Every request the page makes from here on to an origin other than the app's:
// a third party's script, font or image among them, and a send of the error
// reporting, which a page with no error never makes (B4.4). The list grows as
// the page goes on, so a test reads it at its end.
export function thirdPartyRequestsOf(page: Page) {
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== new URL(baseUrl).origin) {
      requests.push(request.url());
    }
  });
  return requests;
}

// Every field of the screen has a label, and the keyboard reaches each of its
// links, buttons and fields in the order the screen shows them, each with a
// focus that can be seen. The page is just loaded, and its form is ready, so its
// button is enabled. The search for a control is inside the main content, and
// the walk starts at it: the focus goes to the main (C6.6), so the first Tab
// reaches its first control, not the header's skip link and links, which come
// before it since the ticket of the header (C3.1).
export async function expectLabelsAndVisibleFocus(page: Page) {
  const unlabelled = await page
    .locator("main input:not([type=hidden])")
    .evaluateAll((inputs) =>
      inputs
        .filter((input) => !(input as HTMLInputElement).labels?.length)
        .map((input) => input.outerHTML),
    );
  expect(unlabelled).toEqual([]);

  await page.locator("main").focus();
  const controls = await page
    .locator("main :is(a[href], button, input:not([type=hidden]))")
    .all();
  expect(controls.length).toBeGreaterThan(0);
  for (const control of controls) {
    await page.keyboard.press("Tab");
    await expectVisibleFocus(control);
  }
}

// The control has the focus, and an outline that shows it.
export async function expectVisibleFocus(control: Locator) {
  await expect(control).toBeFocused();
  const outline = await control.evaluate((element) => {
    const { outlineStyle, outlineWidth } = getComputedStyle(element);
    return { outlineStyle, outlineWidth };
  });
  expect(outline.outlineStyle).not.toBe("none");
  expect(parseFloat(outline.outlineWidth)).toBeGreaterThan(0);
}
