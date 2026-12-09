import type { Page } from "@playwright/test";
import { baseUrl } from "./environment";
import { expect } from "./test";

// What A3.11 asks of every screen of the story 21, checked on the page the
// browser shows.

// What the browser's error reporting sends to its provider, here the E2E's
// fake one on this machine (B4.4): a send of the app's own, no third party's
// script, font or image.
function isErrorReportingSend(url: URL, method: string) {
  return (
    method === "POST" &&
    url.hostname === "localhost" &&
    /^\/api\/\d+\/envelope\/$/.test(url.pathname)
  );
}

// Every request the page makes from here on to an origin other than the app's:
// a third party's script, font or image among them. The list grows as the page
// goes on, so a test reads it at its end.
export function thirdPartyRequestsOf(page: Page) {
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.origin !== new URL(baseUrl).origin &&
      !isErrorReportingSend(url, request.method())
    ) {
      requests.push(request.url());
    }
  });
  return requests;
}

// Every field of the screen has a label, and the keyboard reaches each of its
// links, buttons and fields in the order the screen shows them, each with a
// focus that can be seen. The page is just loaded, so the first Tab starts at
// its top, and its form is ready, so its button is enabled.
export async function expectLabelsAndVisibleFocus(page: Page) {
  const unlabelled = await page
    .locator("main input:not([type=hidden])")
    .evaluateAll((inputs) =>
      inputs
        .filter((input) => !(input as HTMLInputElement).labels?.length)
        .map((input) => input.outerHTML),
    );
  expect(unlabelled).toEqual([]);

  const controls = await page
    .locator("main :is(a[href], button, input:not([type=hidden]))")
    .all();
  expect(controls.length).toBeGreaterThan(0);
  for (const control of controls) {
    await page.keyboard.press("Tab");
    await expect(control).toBeFocused();
    const outline = await control.evaluate((element) => {
      const { outlineStyle, outlineWidth } = getComputedStyle(element);
      return { outlineStyle, outlineWidth };
    });
    expect(outline.outlineStyle).not.toBe("none");
    expect(parseFloat(outline.outlineWidth)).toBeGreaterThan(0);
  }
}
