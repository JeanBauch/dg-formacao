import type { Page } from "@playwright/test";
import { baseUrl } from "./support/environment";
import { moveFocus } from "./support/keyboard";
import { expect, test, threeEngines } from "./support/test";

// Seam 5, against the production server: the site's header (C3), as a visitor
// with no session sees it. What the header holds, link by link, is the
// component test's (src/ui/site/site-header.test.tsx); here is what only a
// browser, or the server's own answer, shows.

// The night's ground and its text, as TOKENS.md gives them (--background and
// --foreground of the night), in the format the browser computes.
const night = {
  backgroundColor: "rgb(11, 17, 30)",
  color: "rgb(255, 255, 255)",
};

test("the header is in the HTML the server sends, before any script, with its links and the current page marked (C3.1)", async ({
  request,
}) => {
  const html = await (await request.get("/")).text();

  // One header, and so one banner landmark.
  expect(html.match(/<header[\s>]/g)).toHaveLength(1);
  const links = [...html.matchAll(/<a\s[^>]*>/g)].map(([tag]) => tag);
  for (const href of ["/", "/quem-somos", "/nossa-fe", "/cursos"]) {
    expect(links.some((tag) => tag.includes(`href="${href}"`))).toBe(true);
  }
  expect(links.some((tag) => tag.includes('href="/entrar"'))).toBe(true);
  expect(links.some((tag) => tag.includes('href="/cadastro"'))).toBe(true);
  // The current page is marked in the HTML itself, for a screen reader that
  // reads it before the page is alive: the start, and no other.
  const current = links.filter((tag) => tag.includes('aria-current="page"'));
  expect(current).toHaveLength(1);
  expect(current[0]).toContain('href="/"');
});

test("a page has one header, one footer and one main, and the current page is marked in each page's own link (C3.1)", async ({
  page,
}) => {
  await page.goto("/");

  await expect(page.getByRole("banner")).toHaveCount(1);
  await expect(page.getByRole("contentinfo")).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(
    page
      .getByRole("banner")
      .getByRole("navigation", { name: "Navegação principal" })
      .getByRole("link", { name: "Início" }),
  ).toHaveAttribute("aria-current", "page");
});

// C3.10 (WCAG 2.4.1): the first stop of the keyboard is "Pular para o
// conteúdo", which shows when it has the focus and leads to the main content.
async function expectSkipLinkFirst(
  page: Page,
  linkKey: Parameters<typeof moveFocus>[1],
) {
  // In the order of the page, the skip link is the first thing the keyboard
  // can reach, whatever the engine's key for links.
  const first = await page.evaluate(
    () =>
      document.querySelector<HTMLElement>(
        "a[href], button:not([disabled]), input:not([type=hidden]), [tabindex]:not([tabindex='-1'])",
      )?.textContent,
  );
  expect(first).toBe("Pular para o conteúdo");

  const skipLink = page.getByRole("link", { name: "Pular para o conteúdo" });
  if (linkKey === null) {
    // No key reaches a link in this engine: the link takes the focus by script,
    // which is how far a test can go (Nota 3 of the F3).
    await skipLink.focus();
  } else {
    await moveFocus(page, linkKey);
  }
  await expect(skipLink).toBeFocused();
  // It appears when it has the focus: it has a size, and it is in the window.
  await expect(skipLink).toBeInViewport({ ratio: 1 });
  const box = (await skipLink.boundingBox())!;
  expect(box.width).toBeGreaterThan(40);
  expect(box.height).toBeGreaterThan(16);

  await skipLink.press("Enter");
  await expect(page).toHaveURL(/#conteudo$/);
  await expect(page.getByRole("main")).toBeFocused();
}

test(
  "the first focus of the page is 'Pular para o conteúdo', which shows with the focus and leads to the main content (C3.10)",
  threeEngines,
  async ({ page, linkKey }) => {
    await page.goto("/");

    await expectSkipLinkFirst(page, linkKey);
  },
);

test(
  "the first focus of the page of an address with no page is the skip link too (C3.10)",
  threeEngines,
  async ({ page, linkKey }) => {
    await page.goto("/pagina-que-nao-existe");

    await expectSkipLinkFirst(page, linkKey);
  },
);

test.describe("the menu below 768px (C3.9)", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  // The trigger is hidden from the accessibility tree while the menu is open,
  // so a test that follows it across the opening asks for it with `includeHidden`.
  const menuButton = (page: Page) =>
    page.getByRole("button", { name: "Abrir menu", includeHidden: true });
  const menu = (page: Page) => page.getByRole("dialog", { name: "Menu" });

  async function expectMenuWithItsLinks(page: Page) {
    await expect(menu(page)).toBeVisible();
    await expect(menuButton(page)).toHaveAttribute("aria-expanded", "true");
    for (const name of [
      "Início",
      "Quem Somos",
      "Nossa Fé",
      "Catálogo",
      "Entrar",
      "Criar conta",
    ]) {
      await expect(menu(page).getByRole("link", { name })).toBeVisible();
    }
  }

  test(
    "the button has a name, says the menu is closed, and shares a row with the brand at 320px",
    threeEngines,
    async ({ page }) => {
      await page.goto("/");

      const button = page.getByRole("button", { name: "Abrir menu" });
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute("aria-expanded", "false");
      await expect(menu(page)).toHaveCount(0);
      const brand = (await page
        .getByRole("banner")
        .getByRole("link", { name: "DG Formação IBAV Sorocaba" })
        .boundingBox())!;
      const burger = (await button.boundingBox())!;
      expect(burger.x).toBeGreaterThanOrEqual(brand.x + brand.width);
      expect(
        Math.abs(burger.y + burger.height / 2 - (brand.y + brand.height / 2)),
      ).toBeLessThan(8);
      // The four links are in the menu, not in the header, at this width, and
      // so are "Entrar" and "Criar conta".
      await expect(
        page
          .getByRole("banner")
          .getByRole("navigation", { name: "Navegação principal" }),
      ).toBeHidden();
      for (const name of ["Entrar", "Criar conta"]) {
        await expect(
          page.getByRole("banner").getByRole("link", { name }),
        ).toBeHidden();
      }
    },
  );

  test(
    "opens by click, Enter and Space, and the menu holds the four links, 'Entrar' and 'Criar conta'",
    threeEngines,
    async ({ page }) => {
      await page.goto("/");
      const button = page.getByRole("button", { name: "Abrir menu" });

      await button.click();
      await expectMenuWithItsLinks(page);
      await page.keyboard.press("Escape");
      await expect(menu(page)).toHaveCount(0);

      await button.focus();
      await page.keyboard.press("Enter");
      await expectMenuWithItsLinks(page);
      await page.keyboard.press("Escape");
      await expect(menu(page)).toHaveCount(0);

      await button.focus();
      await page.keyboard.press("Space");
      await expectMenuWithItsLinks(page);
    },
  );

  test.describe("with a touch screen", () => {
    test.use({ hasTouch: true });

    test("opens by touch", async ({ page }) => {
      await page.goto("/");

      await page.getByRole("button", { name: "Abrir menu" }).tap();

      await expectMenuWithItsLinks(page);
    });
  });

  test(
    "keeps the focus inside while open, and Esc closes it and gives the focus back to the button",
    threeEngines,
    async ({ page, linkKey }) => {
      await page.goto("/");
      await page.getByRole("button", { name: "Abrir menu" }).click();
      await expect(menu(page)).toBeVisible();
      const items = menu(page).locator("a[href], button");
      const count = await items.count();
      // The close button, the four links, and the two of the session.
      expect(count).toBe(7);
      const focusIsInside = () =>
        menu(page).evaluate((panel) => panel.contains(document.activeElement));
      expect(await focusIsInside()).toBe(true);

      // With a key that reaches links, every step stays inside, a full turn and
      // more, both ways. Without one, the steps past the buttons are not
      // possible, and the loop at the ends is what is left to prove.
      if (linkKey !== null) {
        for (let step = 0; step < count + 2; step += 1) {
          await moveFocus(page, linkKey);
          expect(await focusIsInside()).toBe(true);
        }
        for (let step = 0; step < count + 2; step += 1) {
          await moveFocus(page, linkKey, { backwards: true });
          expect(await focusIsInside()).toBe(true);
        }
      }
      // The ends of the loop: past the last item the focus returns to the first,
      // and before the first it goes to the last.
      await items.last().focus();
      await moveFocus(page, linkKey);
      await expect(items.first()).toBeFocused();
      await moveFocus(page, linkKey, { backwards: true });
      await expect(items.last()).toBeFocused();

      await page.keyboard.press("Escape");

      await expect(menu(page)).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Abrir menu" }),
      ).toBeFocused();
    },
  );

  // A notebook of 1280x1024 at 400% of zoom (C3.11, WCAG 1.4.10): the menu is
  // taller than the window, and the page under it does not scroll while it is
  // open, so the menu itself must scroll to its last link.
  test.describe("in a window of 320x256", () => {
    test.use({ viewport: { width: 320, height: 256 } });

    test(
      "the menu scrolls within the window, and its last link, 'Criar conta', is reached and followed",
      threeEngines,
      async ({ page }) => {
        await page.goto("/");
        await page.getByRole("button", { name: "Abrir menu" }).click();
        await expect(menu(page)).toBeVisible();
        const signUp = menu(page).getByRole("link", { name: "Criar conta" });

        await signUp.focus();

        await expect(signUp).toBeInViewport({ ratio: 1 });
        await signUp.click();
        await expect(page).toHaveURL(`${baseUrl}/cadastro`);
      },
    );
  });

  test("following a link closes the menu", threeEngines, async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Abrir menu" }).click();

    await menu(page).getByRole("link", { name: "Entrar" }).click();

    await expect(page).toHaveURL(`${baseUrl}/entrar`);
    await expect(menu(page)).toHaveCount(0);
  });

  // The switch at 768px is a media query, which every engine reads the same
  // way: Chromium proves it (Tailwind's `md` is 48rem).
  test("the header shows its own links from 768px, and a menu left open closes as the window grows", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 767, height: 640 });
    await page.goto("/");
    const links = page
      .getByRole("banner")
      .getByRole("navigation", { name: "Navegação principal" });
    await expect(
      page.getByRole("button", { name: "Abrir menu" }),
    ).toBeVisible();
    await expect(links).toBeHidden();

    await page.getByRole("button", { name: "Abrir menu" }).click();
    await expect(menu(page)).toBeVisible();
    await page.setViewportSize({ width: 768, height: 640 });

    await expect(menu(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Abrir menu" })).toBeHidden();
    await expect(links).toBeVisible();
    await expect(links.getByRole("link")).toHaveCount(4);
  });
});

// C3.11: the header stays at the top of a scrolled page, at any width, and what
// the focus or an anchor leads to is not under it. The pages are short, so the
// test puts a long stretch of content before and after the target.
async function addScrollableContentAround(page: Page) {
  // After React has taken the page over: before it, hydration may drop a node
  // it did not render. React marks each element it owns with a key of its own.
  await page.waitForFunction(() =>
    Object.keys(document.querySelector("main")!).some((key) =>
      key.startsWith("__reactFiber"),
    ),
  );
  await page.evaluate(() => {
    const main = document.querySelector("main")!;
    const before = document.createElement("div");
    before.style.height = "3000px";
    const target = document.createElement("button");
    target.id = "alvo";
    target.textContent = "Alvo";
    const after = document.createElement("div");
    after.style.height = "3000px";
    main.append(before, target, after);
  });
}

const scrollToTheEnd = (page: Page) =>
  page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );

for (const size of [
  { width: 1280, height: 720 },
  { width: 320, height: 640 },
]) {
  test(
    `at ${size.width}x${size.height}, the header stays at the top of a scrolled page, and the focus and an anchor do not lead under it (C3.11)`,
    threeEngines,
    async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto("/");
      await addScrollableContentAround(page);
      const header = page.getByRole("banner");
      const target = page.locator("#alvo");

      await scrollToTheEnd(page);

      await expect(header).toBeInViewport({ ratio: 1 });
      const headerBox = (await header.boundingBox())!;
      expect(headerBox.y).toBe(0);
      const headerBottom = headerBox.y + headerBox.height;

      // The target is above the window: the focus brings it to the edge, which
      // must be the header's lower edge, not the window's.
      await target.focus();
      const focused = (await target.boundingBox())!;
      expect(focused.y).toBeGreaterThanOrEqual(headerBottom - 0.5);

      await scrollToTheEnd(page);
      await page.evaluate(() => {
        location.hash = "alvo";
      });
      await expect
        .poll(async () => (await target.boundingBox())!.y)
        .toBeGreaterThanOrEqual(headerBottom - 0.5);
      await expect(header).toBeInViewport({ ratio: 1 });
    },
  );
}

test(
  "in a window shorter than 320px, the header scrolls with the page (C3.11, WCAG C34)",
  threeEngines,
  async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 256 });
    await page.goto("/");
    await addScrollableContentAround(page);
    const header = page.getByRole("banner");

    const position = await header.evaluate(
      (element) => getComputedStyle(element).position,
    );
    await page.evaluate(() => window.scrollTo(0, 400));

    expect(position).toBe("static");
    await expect(header).not.toBeInViewport();
    expect((await header.boundingBox())!.y).toBeLessThan(0);
  },
);

test.describe("with scripts off (C3.12)", () => {
  // The common test's watch over the policy is blind here: it listens to the
  // violations with a script of the page, which a page without scripts never
  // runs. The same pages pass the watch in the tests above, with scripts on.
  test.use({ javaScriptEnabled: false });

  test("the header is night and readable, the links work, and the session's place says 'Entrar'", async ({
    page,
  }) => {
    await page.goto("/");

    const header = page.getByRole("banner");
    const painted = await header.evaluate((element) => {
      const { backgroundColor, color } = getComputedStyle(element);
      return { backgroundColor, color };
    });
    expect(painted).toEqual(night);
    const links = header
      .getByRole("navigation", { name: "Navegação principal" })
      .getByRole("link");
    expect(
      await links.evaluateAll((all) =>
        all.map((link) => link.getAttribute("href")),
      ),
    ).toEqual(["/", "/quem-somos", "/nossa-fe", "/cursos"]);

    await header.getByRole("link", { name: "Entrar" }).click();

    await expect(page).toHaveURL(`${baseUrl}/entrar`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Entrar");
  });

  test.describe("at 320px", () => {
    test.use({ viewport: { width: 320, height: 640 } });

    test("the menu, which needs a script, is out of the way, and the footer holds the same links", async ({
      page,
    }) => {
      await page.goto("/");

      await expect(
        page.getByRole("button", { name: "Abrir menu" }),
      ).toBeHidden();
      const footerLinks = page
        .getByRole("contentinfo")
        .getByRole("navigation", { name: "Rodapé" })
        .getByRole("link");
      await expect(footerLinks).toHaveText([
        "Início",
        "Catálogo",
        "Quem Somos",
        "Nossa Fé",
        "Criar conta",
      ]);
      for (const link of await footerLinks.all())
        await expect(link).toBeVisible();
    });

    // The footer's links are the spec's (C3.5), with no "Entrar": the header
    // keeps it, on the brand's row, while "Criar conta" is the footer's.
    test("the header shows 'Entrar' on the brand's row, inside the window, and it leads to the sign-in", async ({
      page,
    }) => {
      await page.goto("/");
      const header = page.getByRole("banner");
      const signIn = header.getByRole("link", { name: "Entrar" });

      await expect(signIn).toBeVisible();
      await expect(signIn).toBeInViewport({ ratio: 1 });
      await expect(
        header.getByRole("link", { name: "Criar conta" }),
      ).toBeHidden();
      const brand = (await header
        .getByRole("link", { name: "DG Formação IBAV Sorocaba" })
        .boundingBox())!;
      const box = (await signIn.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(brand.x + brand.width);
      expect(
        Math.abs(box.y + box.height / 2 - (brand.y + brand.height / 2)),
      ).toBeLessThan(8);
      expect(box.height).toBeGreaterThanOrEqual(44);

      await signIn.click();

      await expect(page).toHaveURL(`${baseUrl}/entrar`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Entrar",
      );
    });
  });
});
