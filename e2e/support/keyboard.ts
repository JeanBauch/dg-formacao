import type { Browser, Page } from "@playwright/test";

// Nota 3 of the F3 (Teclado no WebKit): in Safari, and in the WebKit that
// Playwright drives on some systems, Tab reaches buttons and fields but not
// links, and Option+Tab (Alt+Tab here) does. A test that walks the links with
// the keyboard asks which key does it in the engine it runs on, once per
// worker (the `linkKey` fixture of the common test), and presses that one. An
// engine none of the two serves has no key for links: the test reaches the
// ends of what it checks with `focus()` and proves what the key still does.
export type LinkKey = "Tab" | "Alt+Tab" | null;

// Asks the engine, on a blank page of its own, which key moves the focus to a
// link. It is no screen of the app, so it has no response and no policy: a page
// opened apart from the common test, which this file is on the list of that
// check (src/domain/config/repository-files.test.ts).
export async function probeLinkKey(browser: Browser): Promise<LinkKey> {
  // Opened apart from the common test: the page is blank, with no policy.
  const page = await browser.newPage();
  try {
    await page.setContent('<a href="#probe">link</a>');
    for (const key of ["Tab", "Alt+Tab"] as const) {
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await page.keyboard.press(key);
      const reached = await page.evaluate(
        () => document.activeElement?.tagName === "A",
      );
      if (reached) return key;
    }
    return null;
  } finally {
    await page.close();
  }
}

// The key that moves the focus to the next element, or, with `backwards`, to
// the previous one, as the engine takes it for links. An engine with no key
// for links gets Tab, which still moves the focus past buttons and fields, and
// past the ends of a trap, which a script handles.
export async function moveFocus(
  page: Page,
  linkKey: LinkKey,
  { backwards = false }: { backwards?: boolean } = {},
) {
  const alt = linkKey === "Alt+Tab" ? "Alt+" : "";
  await page.keyboard.press(`${alt}${backwards ? "Shift+" : ""}Tab`);
}
